import { create } from 'zustand';
import {
  NodeData,
  EdgeData,
  StimulusData,
  OutputRuleData,
  TelemetryFrame,
  NeuronType,
  MonteCarloConfig,
  MonteCarloResult,
  MotifTemplate,
  MotifCategory
} from '../types/circuit';
import { simClient } from '../services/simClient';

export type ToolMode = 'select' | 'place_excitatory' | 'place_inhibitory' | 'place_pacemaker' | 'wire';
export type RightTab = 'inspector' | 'markov' | 'motifs';

export const computeAxonBiophysics = (
  p1: [number, number, number],
  p2: [number, number, number],
  diameterUm: number = 0.60
) => {
  const dx = p2[0] - p1[0];
  const dy = p2[1] - p1[1];
  const dz = p2[2] - p1[2];
  const distUnits = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const distUm = Math.max(20.0, distUnits * 5.0); // 1 grid unit = 5 um
  const diam = Math.max(0.10, diameterUm);
  const velocityUmPerMs = 600.0 * Math.sqrt(diam); // 0.6 m/s * sqrt(d) = 600 um/ms * sqrt(d)
  const delayMs = Math.max(0.01, distUm / velocityUmPerMs);
  const lambdaUm = 800.0 * Math.sqrt(diam / 0.60);
  const attenuation = Math.exp(-distUm / lambdaUm);
  return { distUm, delayMs, velocityUmPerMs, attenuation };
};

export const calculateRequiredSimulations = (
  numNeurons: number,
  numEdges: number,
  confidence: number = 0.95,
  errorMargin: number = 0.05
): number => {
  const numParameters = 3 * numEdges + numNeurons;
  if (numParameters === 0) return 0;
  let z = 1.96;
  if (confidence <= 0.91) z = 1.645;
  else if (confidence >= 0.98) z = 2.576;
  const err = Math.max(0.005, errorMargin);
  const baseN = (z * z * 0.25) / (err * err);
  const required = Math.floor(baseN * Math.log1p(numParameters));
  const minRequired = 10 * numParameters;
  return Math.max(required, minRequired);
};

interface CircuitState {
  nodes: NodeData[];
  edges: EdgeData[];
  stimuli: Record<number, StimulusData>;
  outputs: Record<number, OutputRuleData>;

  selectedNodeId: number | null;
  selectedEdgeId: number | null;
  toolMode: ToolMode;
  wireSourceNodeId: number | null;
  activeRightTab: RightTab;

  isPlaying: boolean;
  simSpeed: number;
  dtMs: number; // Numerical integration timestep (0.01 ms = 100 kHz)
  isConnected: boolean;

  latestTelemetry: TelemetryFrame | null;
  voltageHistory: Record<number, { times: number[]; values: number[] }>;

  // Monte Carlo & Markov Chain state
  monteCarloConfig: MonteCarloConfig;
  monteCarloResult: MonteCarloResult | null;
  isRunningMonteCarlo: boolean;
  showMarkovOverlay: boolean;

  // Motif Library state
  motifs: MotifTemplate[];

  // Actions
  setConnected: (connected: boolean) => void;
  setToolMode: (mode: ToolMode) => void;
  setActiveRightTab: (tab: RightTab) => void;
  selectNode: (id: number | null) => void;
  selectEdge: (id: number | null) => void;
  setWireSource: (id: number | null) => void;
  setTimestep: (dtMs: number) => void;

  addNode: (type: NeuronType, position: [number, number, number]) => void;
  removeNode: (id: number) => void;
  updateNode: (id: number, partial: Partial<NodeData>) => void;

  addEdge: (source: number, target: number, weight?: number, delay_ms?: number, diameter_um?: number) => void;
  removeEdge: (id: number) => void;
  updateEdge: (id: number, weight: number, delay_ms: number, diameter_um?: number) => void;

  setStimulus: (stim: StimulusData) => void;
  removeStimulus: (nodeId: number) => void;

  setOutputRule: (rule: OutputRuleData) => void;
  removeOutputRule: (nodeId: number) => void;

  togglePlay: () => void;
  step: (count?: number) => void;
  reset: () => void;
  clearAll: () => void;
  setSimSpeed: (speed: number) => void;

  // Monte Carlo & Markov Actions
  updateMonteCarloConfig: (partial: Partial<MonteCarloConfig>) => void;
  runMonteCarlo: () => void;
  setMonteCarloResult: (result: MonteCarloResult) => void;
  setShowMarkovOverlay: (show: boolean) => void;

  // Motif Actions
  stampMotif: (motif: MotifTemplate, centerPos?: [number, number, number]) => void;
  saveCurrentAsMotif: (name: string, category: MotifCategory, description: string) => void;
  deleteMotif: (id: string) => void;

  ingestTelemetry: (frame: TelemetryFrame) => void;
  loadCircuit: (circuitJson: string) => void;
}

const DEFAULT_IZHIKEVICH: Record<NeuronType, any> = {
  Excitatory: { a: 0.02, b: 0.20, c: -65.0, d: 8.0, v_init: -65.0, u_init: -13.0 },
  Inhibitory: { a: 0.10, b: 0.20, c: -65.0, d: 2.0, v_init: -65.0, u_init: -13.0 },
  Pacemaker:  { a: 0.02, b: 0.25, c: -65.0, d: 0.05, v_init: -65.0, u_init: -13.0 },
};

const DEFAULT_CHEM = {
  tau_clearance_ms: 3.0,
  q_release: 1.0,
  kd_saturation: 2.0,
  hill_coeff: 2.0,
  glc_max: 1.0,
  glc_replenish_rate: 0.05,
  glc_cost_per_spike: 0.06,
  glc_crit: 0.15,
};

const BUILTIN_MOTIFS: MotifTemplate[] = [
  {
    id: 'motif_ff_exc_chain',
    name: 'Feedforward Excitatory Relay',
    category: 'Feedforward',
    description: '3-node glutamatergic synfire chain for signal propagation across distances.',
    nodes: [
      { rel_id: 0, type: 'Excitatory', offset: [-30, 0, 0] },
      { rel_id: 1, type: 'Excitatory', offset: [0, 0, 0] },
      { rel_id: 2, type: 'Excitatory', offset: [30, 0, 0] },
    ],
    edges: [
      { source_rel: 0, target_rel: 1, weight: 18.0, delay_ms: 1.5 },
      { source_rel: 1, target_rel: 2, weight: 18.0, delay_ms: 1.5 },
    ],
    markov_summary: { mean_edge_prob: 0.84, reliability_score: 0.88 }
  },
  {
    id: 'motif_ffi_gate',
    name: 'Feedforward Inhibition (FFI) Gate',
    category: 'Inhibition / Gating',
    description: 'Canonical coincidence detector: input drives both output and an inhibitory interneuron that narrows the integration window.',
    nodes: [
      { rel_id: 0, type: 'Excitatory', offset: [-28, 0, 0] },
      { rel_id: 1, type: 'Inhibitory', offset: [0, 0, -24] },
      { rel_id: 2, type: 'Excitatory', offset: [28, 0, 0] },
    ],
    edges: [
      { source_rel: 0, target_rel: 2, weight: 20.0, delay_ms: 1.2 },
      { source_rel: 0, target_rel: 1, weight: 22.0, delay_ms: 1.0 },
      { source_rel: 1, target_rel: 2, weight: 18.0, delay_ms: 1.8 },
    ],
    markov_summary: { mean_edge_prob: 0.72, reliability_score: 0.91 }
  },
  {
    id: 'motif_ei_oscillator',
    name: 'PING E-I Gamma Oscillator',
    category: 'Feedback / Oscillator',
    description: 'Pyramidal-Interneuron Network Gamma (PING) loop generating rhythmic bursts.',
    nodes: [
      { rel_id: 0, type: 'Pacemaker', offset: [-20, 0, 10] },
      { rel_id: 1, type: 'Excitatory', offset: [15, 0, 15] },
      { rel_id: 2, type: 'Inhibitory', offset: [15, 0, -18] },
    ],
    edges: [
      { source_rel: 0, target_rel: 1, weight: 16.0, delay_ms: 1.5 },
      { source_rel: 1, target_rel: 2, weight: 22.0, delay_ms: 1.2 },
      { source_rel: 2, target_rel: 1, weight: 20.0, delay_ms: 2.5 },
    ],
    markov_summary: { mean_edge_prob: 0.79, reliability_score: 0.85 }
  },
  {
    id: 'motif_wta_lateral',
    name: 'Winner-Take-All Lateral Inhibition',
    category: 'Inhibition / Gating',
    description: 'Two competing excitatory channels mutually suppressing each other via shared GABAergic pool.',
    nodes: [
      { rel_id: 0, type: 'Excitatory', offset: [-25, 0, -20] },
      { rel_id: 1, type: 'Excitatory', offset: [-25, 0, 20] },
      { rel_id: 2, type: 'Inhibitory', offset: [5, 0, 0] },
      { rel_id: 3, type: 'Excitatory', offset: [32, 0, -20] },
      { rel_id: 4, type: 'Excitatory', offset: [32, 0, 20] },
    ],
    edges: [
      { source_rel: 0, target_rel: 3, weight: 20.0, delay_ms: 1.5 },
      { source_rel: 1, target_rel: 4, weight: 20.0, delay_ms: 1.5 },
      { source_rel: 0, target_rel: 2, weight: 18.0, delay_ms: 1.0 },
      { source_rel: 1, target_rel: 2, weight: 18.0, delay_ms: 1.0 },
      { source_rel: 2, target_rel: 3, weight: 22.0, delay_ms: 1.2 },
      { source_rel: 2, target_rel: 4, weight: 22.0, delay_ms: 1.2 },
    ],
    markov_summary: { mean_edge_prob: 0.68, reliability_score: 0.89 }
  },
  {
    id: 'motif_xor_wann',
    name: 'Weight-Agnostic XOR Micro-Circuit',
    category: 'Logic Gate',
    description: 'Topological XOR gate using two excitatory inputs, an intermediate disinhibitory / coincidence stage, and one readout node.',
    nodes: [
      { rel_id: 0, type: 'Excitatory', offset: [-40, 0, -22] },
      { rel_id: 1, type: 'Excitatory', offset: [-40, 0, 22] },
      { rel_id: 2, type: 'Inhibitory', offset: [0, 0, 0] },
      { rel_id: 3, type: 'Excitatory', offset: [40, 0, 0] },
    ],
    edges: [
      { source_rel: 0, target_rel: 3, weight: 20.0, delay_ms: 1.5 },
      { source_rel: 1, target_rel: 3, weight: 20.0, delay_ms: 1.5 },
      { source_rel: 0, target_rel: 2, weight: 14.0, delay_ms: 1.0 },
      { source_rel: 1, target_rel: 2, weight: 14.0, delay_ms: 1.0 },
      { source_rel: 2, target_rel: 3, weight: 28.0, delay_ms: 1.2 },
    ],
    markov_summary: { mean_edge_prob: 0.76, reliability_score: 0.93 }
  }
];

const loadStoredMotifs = (): MotifTemplate[] => {
  try {
    const raw = localStorage.getItem('neuro_custom_motifs_v1');
    if (raw) {
      const custom = JSON.parse(raw) as MotifTemplate[];
      return [...BUILTIN_MOTIFS, ...custom];
    }
  } catch (e) {
    console.warn('Could not load custom motifs from localStorage:', e);
  }
  return BUILTIN_MOTIFS;
};

const saveStoredMotifs = (allMotifs: MotifTemplate[]) => {
  try {
    const custom = allMotifs.filter(m => !m.id.startsWith('motif_'));
    localStorage.setItem('neuro_custom_motifs_v1', JSON.stringify(custom));
  } catch (e) {
    console.warn('Failed to persist motifs:', e);
  }
};

const generateDefaultVoltageTrace = () => {
  const values: number[] = [];
  const times: number[] = [];
  let v = -65.0;
  let u = -13.0;
  const a = 0.02, b = 0.2, c = -65.0, d = 8.0;
  const I = 10.0;
  const dt = 0.25;
  for (let t = 0; t <= 120.0; t += dt) {
    const dv = (0.04 * v * v + 5 * v + 140 - u + I) * dt;
    const du = a * (b * v - u) * dt;
    v += dv;
    u += du;
    if (v >= 30.0) {
      values.push(30.0);
      times.push(t);
      v = c;
      u += d;
    } else {
      values.push(v);
      times.push(t);
    }
  }
  return { times, values };
};

export const useCircuitStore = create<CircuitState>((set, get) => ({
  nodes: [
    {
      id: 1,
      type: 'Excitatory',
      position: [-26, 0, -14],
      izhikevich: { ...DEFAULT_IZHIKEVICH.Excitatory },
      chemical: { ...DEFAULT_CHEM },
    },
    {
      id: 2,
      type: 'Inhibitory',
      position: [0, 0, 20],
      izhikevich: { ...DEFAULT_IZHIKEVICH.Inhibitory },
      chemical: { ...DEFAULT_CHEM },
    },
    {
      id: 3,
      type: 'Excitatory',
      position: [26, 0, -14],
      izhikevich: { ...DEFAULT_IZHIKEVICH.Excitatory },
      chemical: { ...DEFAULT_CHEM },
    }
  ],
  edges: [
    {
      id: 1,
      source: 1,
      target: 2,
      weight: 22.0,
      diameter_um: 0.65,
      distance_um: 310.0,
      delay_ms: 0.65,
    },
    {
      id: 2,
      source: 2,
      target: 3,
      weight: 24.0,
      diameter_um: 0.70,
      distance_um: 310.0,
      delay_ms: 0.60,
    },
    {
      id: 3,
      source: 1,
      target: 3,
      weight: 18.0,
      diameter_um: 0.55,
      distance_um: 520.0,
      delay_ms: 1.15,
    }
  ],
  stimuli: {
    1: {
      target_neuron_id: 1,
      waveform: 'PulseTrain',
      amplitude_pa: 25.0,
      frequency_hz: 40.0,
      duty_cycle: 0.5,
      phase_deg: 0.0,
      active: true,
    }
  },
  outputs: {
    3: {
      target_neuron_id: 3,
      mode: 'SpikeCount',
      window_ms: 50.0,
      threshold: 2.0,
    }
  },

  selectedNodeId: 1,
  selectedEdgeId: null,
  toolMode: 'select',
  wireSourceNodeId: null,
  activeRightTab: 'markov',

  isPlaying: false,
  simSpeed: 1.0,
  dtMs: 0.01,
  isConnected: true,

  latestTelemetry: {
    type: 'TELEMETRY',
    time_ms: 100.0,
    step_count: 10000,
    dt_ms: 0.01,
    active_spikes_count: 2,
    spiked_indices: [],
    voltages: [-48.2, -65.0, -56.8],
    transmitters: [1.35, 0.15, 0.72],
    glucose: [0.82, 0.96, 0.89],
    output_decisions: [
      { target_neuron_id: 3, raw_value: 2.0, firing_rate_hz: 35.0, boolean_decision: true, total_spikes: 4 }
    ],
  },
  voltageHistory: {
    1: generateDefaultVoltageTrace(),
  },

  monteCarloConfig: {
    num_trials: 384,
    auto_calibrate: true,
    confidence: 0.95,
    error_margin: 0.05,
    trial_duration_ms: 100.0,
    causal_window_ms: 15.0,
    weight_sigma: 0.40,
    diameter_mean_um: 0.60,
    diameter_sigma: 0.25,
    chem_jitter: 0.20,
    v_noise_std: 1.5,
  },
  monteCarloResult: {
    type: 'MONTE_CARLO_RESULT',
    num_trials: 384,
    recommended_trials: 384,
    trial_duration_ms: 100.0,
    wall_time_ms: 14.8,
    node_ids: [1, 2, 3],
    transition_matrix: [
      0.0, 0.78, 0.42,
      0.12, 0.0, 0.85,
      0.08, 0.15, 0.0
    ],
    edge_stats: [
      { edge_id: 1, source_id: 1, target_id: 2, transition_probability: 0.78, mean_sampled_weight: 21.8, std_sampled_weight: 4.2, mean_sampled_delay_ms: 0.65, std_sampled_delay_ms: 0.08, mean_latency_ms: 0.65 },
      { edge_id: 2, source_id: 2, target_id: 3, transition_probability: 0.85, mean_sampled_weight: 24.1, std_sampled_weight: 5.1, mean_sampled_delay_ms: 0.60, std_sampled_delay_ms: 0.07, mean_latency_ms: 0.60 },
      { edge_id: 3, source_id: 1, target_id: 3, transition_probability: 0.42, mean_sampled_weight: 17.9, std_sampled_weight: 3.8, mean_sampled_delay_ms: 1.15, std_sampled_delay_ms: 0.14, mean_latency_ms: 1.15 }
    ],
    node_stats: [
      { node_id: 1, mean_firing_rate_hz: 42.0, firing_probability: 0.94, mean_glucose_min: 0.78, starvation_probability: 0.01 },
      { node_id: 2, mean_firing_rate_hz: 28.0, firing_probability: 0.76, mean_glucose_min: 0.88, starvation_probability: 0.00 },
      { node_id: 3, mean_firing_rate_hz: 35.0, firing_probability: 0.82, mean_glucose_min: 0.81, starvation_probability: 0.00 }
    ]
  },
  isRunningMonteCarlo: false,
  showMarkovOverlay: true,

  motifs: loadStoredMotifs(),

  setConnected: (connected) => set({ isConnected: connected }),
  setToolMode: (mode) => set({ toolMode: mode, wireSourceNodeId: null }),
  setActiveRightTab: (tab) => set({ activeRightTab: tab }),
  selectNode: (id) => set({ selectedNodeId: id, selectedEdgeId: null }),
  selectEdge: (id) => set({ selectedEdgeId: id, selectedNodeId: null }),
  setWireSource: (id) => set({ wireSourceNodeId: id }),
  setTimestep: (dtMs) => {
    set({ dtMs });
    simClient.setTimestep(dtMs);
  },

  addNode: (type, position) => {
    const nodes = get().nodes;
    const nextId = nodes.length > 0 ? Math.max(...nodes.map(n => n.id)) + 1 : 1;
    const newNode: NodeData = {
      id: nextId,
      type,
      position,
      izhikevich: { ...DEFAULT_IZHIKEVICH[type] },
      chemical: { ...DEFAULT_CHEM },
    };

    set({ nodes: [...nodes, newNode], selectedNodeId: nextId });
    simClient.placeNeuron(newNode);
  },

  removeNode: (id) => {
    const nodes = get().nodes.filter(n => n.id !== id);
    const edges = get().edges.filter(e => e.source !== id && e.target !== id);
    const stimuli = { ...get().stimuli };
    delete stimuli[id];
    const outputs = { ...get().outputs };
    delete outputs[id];

    set({
      nodes,
      edges,
      stimuli,
      outputs,
      selectedNodeId: get().selectedNodeId === id ? null : get().selectedNodeId
    });
    simClient.removeNeuron(id);
  },

  updateNode: (id, partial) => {
    const nodes = get().nodes.map(n => {
      if (n.id === id) {
        const updated = { ...n, ...partial };
        simClient.updateNeuron(id, updated.type, updated.izhikevich, updated.chemical);
        return updated;
      }
      return n;
    });
    set({ nodes });
  },

  addEdge: (source, target, weight = 18.0, delay_ms, diameter_um = 0.60) => {
    if (source === target) return;
    const edges = get().edges;
    const nodes = get().nodes;
    const srcNode = nodes.find(n => n.id === source);
    const dstNode = nodes.find(n => n.id === target);

    let computedDist = 100.0;
    let computedDelay = delay_ms;
    if (srcNode && dstNode) {
      const bio = computeAxonBiophysics(srcNode.position, dstNode.position, diameter_um);
      computedDist = bio.distUm;
      if (computedDelay === undefined || computedDelay <= 0) {
        computedDelay = Number(bio.delayMs.toFixed(2));
      }
    } else if (computedDelay === undefined) {
      computedDelay = 1.5;
    }

    const nextId = edges.length > 0 ? Math.max(...edges.map(e => e.id)) + 1 : 1;
    const newEdge: EdgeData = {
      id: nextId,
      source,
      target,
      weight,
      delay_ms: computedDelay,
      diameter_um,
      distance_um: computedDist,
    };

    set({ edges: [...edges, newEdge], selectedEdgeId: nextId, wireSourceNodeId: null });
    simClient.connectEdge(newEdge);
  },

  removeEdge: (id) => {
    const edges = get().edges.filter(e => e.id !== id);
    set({
      edges,
      selectedEdgeId: get().selectedEdgeId === id ? null : get().selectedEdgeId
    });
    simClient.disconnectEdge(id);
  },

  updateEdge: (id, weight, delay_ms, diameter_um) => {
    const nodes = get().nodes;
    const edges = get().edges.map(e => {
      if (e.id === id) {
        const diam = diameter_um ?? e.diameter_um ?? 0.60;
        const srcNode = nodes.find(n => n.id === e.source);
        const dstNode = nodes.find(n => n.id === e.target);
        let distUm = e.distance_um;
        if (srcNode && dstNode) {
          const bio = computeAxonBiophysics(srcNode.position, dstNode.position, diam);
          distUm = bio.distUm;
        }
        const updated: EdgeData = { ...e, weight, delay_ms, diameter_um: diam, distance_um: distUm };
        simClient.updateEdge(id, weight, delay_ms, diam);
        return updated;
      }
      return e;
    });
    set({ edges });
  },

  setStimulus: (stim) => {
    const stimuli = { ...get().stimuli, [stim.target_neuron_id]: stim };
    set({ stimuli });
    simClient.setStimulus(stim);
  },

  removeStimulus: (nodeId) => {
    const stimuli = { ...get().stimuli };
    delete stimuli[nodeId];
    set({ stimuli });
    simClient.setStimulus({
      target_neuron_id: nodeId,
      waveform: 'None',
      amplitude_pa: 0,
      frequency_hz: 0,
      duty_cycle: 0,
      phase_deg: 0,
      active: false,
    });
  },

  setOutputRule: (rule) => {
    const outputs = { ...get().outputs, [rule.target_neuron_id]: rule };
    set({ outputs });
    simClient.setOutputRule(rule);
  },

  removeOutputRule: (nodeId) => {
    const outputs = { ...get().outputs };
    delete outputs[nodeId];
    set({ outputs });
  },

  togglePlay: () => {
    const nextPlay = !get().isPlaying;
    set({ isPlaying: nextPlay });
    simClient.simControl(nextPlay ? 'PLAY' : 'PAUSE', get().simSpeed);
  },

  step: (count = 1) => {
    set({ isPlaying: false });
    simClient.simControl('STEP', get().simSpeed, count);
  },

  reset: () => {
    set({ isPlaying: false, voltageHistory: {} });
    simClient.simControl('RESET');
  },

  clearAll: () => {
    set({
      nodes: [],
      edges: [],
      stimuli: {},
      outputs: {},
      selectedNodeId: null,
      selectedEdgeId: null,
      voltageHistory: {},
      monteCarloResult: null,
    });
    simClient.simControl('CLEAR_ALL');
  },

  setSimSpeed: (speed) => {
    set({ simSpeed: speed });
    if (get().isPlaying) {
      simClient.simControl('PLAY', speed);
    }
  },

  updateMonteCarloConfig: (partial) => {
    set({ monteCarloConfig: { ...get().monteCarloConfig, ...partial } });
  },

  runMonteCarlo: () => {
    set({ isRunningMonteCarlo: true, activeRightTab: 'markov' });
    simClient.runMonteCarlo(get().monteCarloConfig);
  },

  setMonteCarloResult: (result) => {
    set({ monteCarloResult: result, isRunningMonteCarlo: false, showMarkovOverlay: true });
  },

  setShowMarkovOverlay: (show) => {
    set({ showMarkovOverlay: show });
  },

  stampMotif: (motif, centerPos = [0, 0, 0]) => {
    const currNodes = get().nodes;
    const currEdges = get().edges;
    let nextNodeId = currNodes.length > 0 ? Math.max(...currNodes.map(n => n.id)) + 1 : 1;
    let nextEdgeId = currEdges.length > 0 ? Math.max(...currEdges.map(e => e.id)) + 1 : 1;

    // Offset slightly if nodes already exist at origin
    const jitterX = currNodes.length > 0 ? (Math.random() - 0.5) * 30 : 0;
    const jitterZ = currNodes.length > 0 ? (Math.random() - 0.5) * 30 : 0;

    const relToActualId: Record<number, number> = {};
    const addedNodes: NodeData[] = [];
    const addedEdges: EdgeData[] = [];

    for (const mn of motif.nodes) {
      const actualId = nextNodeId++;
      relToActualId[mn.rel_id] = actualId;
      const newNode: NodeData = {
        id: actualId,
        type: mn.type,
        position: [
          centerPos[0] + mn.offset[0] + jitterX,
          centerPos[1] + mn.offset[1],
          centerPos[2] + mn.offset[2] + jitterZ,
        ],
        izhikevich: { ...DEFAULT_IZHIKEVICH[mn.type] },
        chemical: { ...DEFAULT_CHEM },
      };
      addedNodes.push(newNode);
      simClient.placeNeuron(newNode);
    }

    for (const me of motif.edges) {
      const src = relToActualId[me.source_rel];
      const dst = relToActualId[me.target_rel];
      if (src !== undefined && dst !== undefined) {
        const srcNode = addedNodes.find(n => n.id === src);
        const dstNode = addedNodes.find(n => n.id === dst);
        const bio = (srcNode && dstNode) ? computeAxonBiophysics(srcNode.position, dstNode.position, 0.60) : null;
        const newEdge: EdgeData = {
          id: nextEdgeId++,
          source: src,
          target: dst,
          weight: me.weight,
          delay_ms: me.delay_ms || (bio ? Number(bio.delayMs.toFixed(2)) : 1.5),
          diameter_um: 0.60,
          distance_um: bio ? bio.distUm : 100.0,
        };
        addedEdges.push(newEdge);
        simClient.connectEdge(newEdge);
      }
    }

    // Automatically attach a default pulse stimulus to the first node of the motif if none exists
    const firstNodeId = addedNodes[0]?.id;
    const updatedStimuli = { ...get().stimuli };
    if (firstNodeId && Object.keys(updatedStimuli).length === 0) {
      const defaultStim: StimulusData = {
        target_neuron_id: firstNodeId,
        waveform: 'PulseTrain',
        amplitude_pa: 25.0,
        frequency_hz: 40.0,
        duty_cycle: 0.5,
        phase_deg: 0.0,
        active: true,
      };
      updatedStimuli[firstNodeId] = defaultStim;
      simClient.setStimulus(defaultStim);
    }

    set({
      nodes: [...currNodes, ...addedNodes],
      edges: [...currEdges, ...addedEdges],
      stimuli: updatedStimuli,
      selectedNodeId: firstNodeId ?? get().selectedNodeId,
    });
  },

  saveCurrentAsMotif: (name, category, description) => {
    const { nodes, edges, monteCarloResult, motifs } = get();
    if (nodes.length === 0) return;

    // Compute centroid
    const cx = nodes.reduce((s, n) => s + n.position[0], 0) / nodes.length;
    const cy = nodes.reduce((s, n) => s + n.position[1], 0) / nodes.length;
    const cz = nodes.reduce((s, n) => s + n.position[2], 0) / nodes.length;

    const idToRel: Record<number, number> = {};
    const motifNodes = nodes.map((n, idx) => {
      idToRel[n.id] = idx;
      return {
        rel_id: idx,
        type: n.type,
        offset: [
          Math.round((n.position[0] - cx) * 10) / 10,
          Math.round((n.position[1] - cy) * 10) / 10,
          Math.round((n.position[2] - cz) * 10) / 10,
        ] as [number, number, number]
      };
    });

    const motifEdges = edges
      .filter(e => idToRel[e.source] !== undefined && idToRel[e.target] !== undefined)
      .map(e => ({
        source_rel: idToRel[e.source],
        target_rel: idToRel[e.target],
        weight: e.weight,
        delay_ms: e.delay_ms,
      }));

    let markov_summary: { mean_edge_prob: number; reliability_score: number } | undefined;
    if (monteCarloResult && monteCarloResult.edge_stats.length > 0) {
      const meanProb =
        monteCarloResult.edge_stats.reduce((acc, s) => acc + s.transition_probability, 0) /
        monteCarloResult.edge_stats.length;
      const meanFire =
        monteCarloResult.node_stats.reduce((acc, n) => acc + n.firing_probability, 0) /
        Math.max(1, monteCarloResult.node_stats.length);
      markov_summary = {
        mean_edge_prob: Number(meanProb.toFixed(2)),
        reliability_score: Number(meanFire.toFixed(2)),
      };
    }

    const newMotif: MotifTemplate = {
      id: `custom_${Date.now()}`,
      name: name.trim() || 'Custom Motif',
      category,
      description: description.trim() || `${nodes.length} neurons, ${edges.length} synapses`,
      nodes: motifNodes,
      edges: motifEdges,
      markov_summary,
    };

    const nextMotifs = [...motifs, newMotif];
    saveStoredMotifs(nextMotifs);
    set({ motifs: nextMotifs });
  },

  deleteMotif: (id) => {
    const nextMotifs = get().motifs.filter(m => m.id !== id);
    saveStoredMotifs(nextMotifs);
    set({ motifs: nextMotifs });
  },

  ingestTelemetry: (frame) => {
    const history = { ...get().voltageHistory };
    const nodes = get().nodes;

    for (let i = 0; i < nodes.length; ++i) {
      const nid = nodes[i].id;
      const v = frame.voltages[i] ?? -65.0;
      if (!history[nid]) {
        history[nid] = { times: [], values: [] };
      }
      history[nid].times.push(frame.time_ms);
      history[nid].values.push(v);

      if (history[nid].times.length > 150) {
        history[nid].times.shift();
        history[nid].values.shift();
      }
    }

    set({ latestTelemetry: frame, voltageHistory: history });
  },

  loadCircuit: (circuitJson) => {
    simClient.importCircuit(circuitJson);
  }
}));

// Connect simulation client events to store
simClient.onStatus((connected) => {
  useCircuitStore.getState().setConnected(connected);
  if (connected) {
    // Sync initial circuit state to daemon on connect
    const state = useCircuitStore.getState();
    for (const n of state.nodes) simClient.placeNeuron(n);
    for (const e of state.edges) simClient.connectEdge(e);
    for (const s of Object.values(state.stimuli)) simClient.setStimulus(s);
    for (const o of Object.values(state.outputs)) simClient.setOutputRule(o);
  }
});

simClient.onTelemetry((frame) => {
  useCircuitStore.getState().ingestTelemetry(frame);
});

simClient.onMonteCarlo((result) => {
  useCircuitStore.getState().setMonteCarloResult(result);
});
