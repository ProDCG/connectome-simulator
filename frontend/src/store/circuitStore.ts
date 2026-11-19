import { create } from 'zustand';
import {
  NodeData,
  EdgeData,
  StimulusData,
  OutputRuleData,
  TelemetryFrame,
  NeuronType,
  HopfieldConfig,
  HopfieldResult,
  MotifTemplate,
  MotifCategory,
  LocalChemParams,
} from '../types/circuit';
import { simClient } from '../services/simClient';
import { evaluateHopfieldLocally } from '../utils/hopfieldSolver';

export type ToolMode = 'select' | 'place_excitatory' | 'place_inhibitory' | 'place_pacemaker' | 'wire';
export type RightTab = 'inspector' | 'hopfield' | 'motifs';

export const computeAxonBiophysics = (
  p1: [number, number, number],
  p2: [number, number, number],
  diameterUm: number = 0.60
) => {
  const dx = p2[0] - p1[0];
  const dy = p2[1] - p1[1];
  const dz = p2[2] - p1[2];
  const distUnits = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const distUm = Math.max(20.0, distUnits * 5.0);
  const diam = Math.max(0.10, diameterUm);
  const velocityUmPerMs = 600.0 * Math.sqrt(diam);
  const delayMs = Math.max(0.01, distUm / velocityUmPerMs);
  const lambdaUm = 800.0 * Math.sqrt(diam / 0.60);
  const attenuation = Math.exp(-distUm / lambdaUm);
  return { distUm, delayMs, velocityUmPerMs, attenuation };
};

export interface CircuitDemoPreset {
  id: string;
  name: string;
  shortLabel: string;
  description: string;
  howItWorks: string[];
  nodes: NodeData[];
  edges: EdgeData[];
  stimuli: Record<number, StimulusData>;
  outputs: Record<number, OutputRuleData>;
}

interface CircuitState {
  nodes: NodeData[];
  edges: EdgeData[];
  stimuli: Record<number, StimulusData>;
  outputs: Record<number, OutputRuleData>;
  activeDemoId: string;

  selectedNodeId: number | null;
  selectedEdgeId: number | null;
  toolMode: ToolMode;
  wireSourceNodeId: number | null;
  activeRightTab: RightTab;

  isPlaying: boolean;
  simSpeed: number;
  dtMs: number;
  isConnected: boolean;

  latestTelemetry: TelemetryFrame | null;
  voltageHistory: Record<number, { times: number[]; values: number[] }>;
  energyHistory: { times: number[]; hopfield: number[]; metabolic: number[] };

  // Hopfield / HFY & Goldman state
  hopfieldConfig: HopfieldConfig;
  hopfieldResult: HopfieldResult | null;
  isRunningHopfield: boolean;
  showHopfieldOverlay: boolean;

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
  loadPresetDemo: (demoId: string) => void;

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

  // Hopfield / HFY Actions
  updateHopfieldConfig: (partial: Partial<HopfieldConfig>) => void;
  runHopfieldAnalysis: (applyOptimization?: boolean) => void;
  setHopfieldResult: (result: HopfieldResult) => void;
  setShowHopfieldOverlay: (show: boolean) => void;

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

const DEFAULT_CHEM: LocalChemParams = {
  tau_clearance_ms: 3.0,
  q_release: 1.0,
  kd_saturation: 2.0,
  hill_coeff: 2.0,
  glc_max: 1.0,
  glc_replenish_rate: 0.05,
  glc_cost_per_spike: 0.06,
  glc_crit: 0.15,
  k_in_init: 140.0,
  k_out_init: 4.0,
  na_in_init: 12.0,
  na_out_init: 145.0,
  cl_in_init: 4.0,
  cl_out_init: 110.0,
  p_k_base: 1.00,
  p_na_base: 0.05,
  p_cl_base: 0.10,
  delta_na_spike: 1.2,
  delta_k_spike: 1.2,
  delta_cl_spike: 0.2,
  pump_rate: 0.08,
};

const BUILTIN_MOTIFS: MotifTemplate[] = [
  {
    id: 'motif_ff_exc_chain',
    name: 'Feedforward Excitatory Relay',
    category: 'Feedforward',
    description: '3-node glutamatergic synfire chain balancing signal propagation against Goldman recovery.',
    nodes: [
      { rel_id: 0, type: 'Excitatory', offset: [-30, 0, 0] },
      { rel_id: 1, type: 'Excitatory', offset: [0, 0, 0] },
      { rel_id: 2, type: 'Excitatory', offset: [30, 0, 0] },
    ],
    edges: [
      { source_rel: 0, target_rel: 1, weight: 18.0, delay_ms: 1.5 },
      { source_rel: 1, target_rel: 2, weight: 18.0, delay_ms: 1.5 },
    ],
    hfy_summary: { mean_hfy_energy: -0.82, energy_efficiency: 0.89 }
  },
  {
    id: 'motif_ffi_gate',
    name: 'Feedforward Inhibition (FFI) Gate',
    category: 'Inhibition / Gating',
    description: 'Canonical coincidence detector: inhibitory interneuron dampens runaway excitation to minimize ATP depletion.',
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
    hfy_summary: { mean_hfy_energy: -1.14, energy_efficiency: 0.92 }
  },
  {
    id: 'motif_ei_oscillator',
    name: 'PING E-I Gamma Oscillator',
    category: 'Feedback / Oscillator',
    description: 'Pyramidal-Interneuron Network Gamma (PING) loop cycling between attractor states.',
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
    hfy_summary: { mean_hfy_energy: -0.64, energy_efficiency: 0.85 }
  },
  {
    id: 'motif_wta_lateral',
    name: 'Winner-Take-All Lateral Inhibition',
    category: 'Inhibition / Gating',
    description: 'Sparse energy-minimalist attractor motif where lateral GABAergic pool silences losing branches.',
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
    hfy_summary: { mean_hfy_energy: -1.48, energy_efficiency: 0.94 }
  },
  {
    id: 'motif_xor_wann',
    name: 'Energy-Minimalist XOR Micro-Circuit',
    category: 'Logic Gate',
    description: 'Topological XOR gate tuned to minimize HFY energy across co-active inputs.',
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
    hfy_summary: { mean_hfy_energy: -1.22, energy_efficiency: 0.91 }
  }
];

const loadStoredMotifs = (): MotifTemplate[] => {
  try {
    const raw = localStorage.getItem('neuro_custom_motifs_v2');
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
    localStorage.setItem('neuro_custom_motifs_v2', JSON.stringify(custom));
  } catch (e) {
    console.warn('Failed to persist motifs:', e);
  }
};

const generateDefaultVoltageTrace = (phaseOffset = 0, drive = 12.0) => {
  const values: number[] = [];
  const times: number[] = [];
  let v = -65.0;
  let u = -13.0;
  const a = 0.02, b = 0.2, c = -65.0, d = 8.0;
  const dt = 0.5;
  for (let idx = 0; idx < 100; idx++) {
    const t = idx * dt;
    const I = idx >= phaseOffset ? drive : 0.0;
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

export const CIRCUIT_DEMOS: CircuitDemoPreset[] = [
  {
    id: 'demo_ffi_microcircuit',
    name: 'Cortical Relay & Inhibitory Gate (4-Neuron Demo)',
    shortLabel: 'Relay + Inh Gate (4N)',
    description: 'Shows directional excitatory signal relay (#1 → #2 → #4) balanced by delayed GABAergic inhibition (#2 → #3 ⊣ #4) to minimize energy & ATP exhaustion.',
    howItWorks: [
      '1. Blue arrows (#1 → #2, #1 → #4): Excitatory spikes travel down axons with finite cable delay and depolarize downstream neurons.',
      '2. Relay amplification (#2 → #4): Neuron #2 sums with #1 to reliably fire Output #4 (LOGIC HIGH).',
      '3. Red inhibitory gate (#2 → #3 ⊣ #4): GABA neuron #3 hyperpolarizes #4 slightly later, preventing runaway spiking and stabilizing a low-energy attractor.',
    ],
    nodes: [
      { id: 1, type: 'Excitatory', position: [-42, 0, 0], izhikevich: { ...DEFAULT_IZHIKEVICH.Excitatory }, chemical: { ...DEFAULT_CHEM } },
      { id: 2, type: 'Excitatory', position: [0, 0, -22], izhikevich: { ...DEFAULT_IZHIKEVICH.Excitatory }, chemical: { ...DEFAULT_CHEM } },
      { id: 3, type: 'Inhibitory', position: [0, 0, 22], izhikevich: { ...DEFAULT_IZHIKEVICH.Inhibitory }, chemical: { ...DEFAULT_CHEM } },
      { id: 4, type: 'Excitatory', position: [42, 0, 0], izhikevich: { ...DEFAULT_IZHIKEVICH.Excitatory }, chemical: { ...DEFAULT_CHEM } },
    ],
    edges: [
      { id: 1, source: 1, target: 2, weight: 34.0, diameter_um: 0.90, distance_um: 237.0, delay_ms: 0.65 },
      { id: 2, source: 2, target: 4, weight: 32.0, diameter_um: 0.85, distance_um: 237.0, delay_ms: 0.65 },
      { id: 3, source: 2, target: 3, weight: 15.0, diameter_um: 0.65, distance_um: 220.0, delay_ms: 0.75 },
      { id: 4, source: 3, target: 4, weight: 24.0, diameter_um: 0.60, distance_um: 237.0, delay_ms: 1.40 },
      { id: 5, source: 1, target: 4, weight: 28.0, diameter_um: 0.80, distance_um: 420.0, delay_ms: 1.15 },
    ],
    stimuli: {
      1: { target_neuron_id: 1, waveform: 'PulseTrain', amplitude_pa: 32.0, frequency_hz: 50.0, duty_cycle: 0.65, phase_deg: 0.0, active: true },
    },
    outputs: {
      4: { target_neuron_id: 4, mode: 'SpikeCount', window_ms: 50.0, threshold: 2.0 },
    },
  },
  {
    id: 'demo_paper_3neuron',
    name: '3-Neuron Paper Walkthrough (#1 → #2 ⊣ #3)',
    shortLabel: '3-Neuron Paper Demo',
    description: 'Matches the 3-neuron mathematical walkthrough in the paper: evaluates all 2³ - 1 = 7 non-zero states and converges to the minimum-energy attractor.',
    howItWorks: [
      '1. Excitatory Neuron #1 drives both #2 (#1 → #2) and #3 (#1 → #3).',
      '2. Inhibitory Neuron #2 suppresses #3 (#2 ⊣ #3), creating competition between [1,1,1] and [1,0,1].',
      '3. Open Hopfield / HFY tab to watch all 7 active states (excluding [0,0,0]) settle to global minimum E*.',
    ],
    nodes: [
      { id: 1, type: 'Excitatory', position: [-32, 0, -14], izhikevich: { ...DEFAULT_IZHIKEVICH.Excitatory }, chemical: { ...DEFAULT_CHEM } },
      { id: 2, type: 'Inhibitory', position: [0, 0, 20], izhikevich: { ...DEFAULT_IZHIKEVICH.Inhibitory }, chemical: { ...DEFAULT_CHEM } },
      { id: 3, type: 'Excitatory', position: [32, 0, -14], izhikevich: { ...DEFAULT_IZHIKEVICH.Excitatory }, chemical: { ...DEFAULT_CHEM } },
    ],
    edges: [
      { id: 1, source: 1, target: 2, weight: 12.0, diameter_um: 0.65, distance_um: 230.0, delay_ms: 0.65 },
      { id: 2, source: 2, target: 3, weight: 24.0, diameter_um: 0.70, distance_um: 230.0, delay_ms: 0.60 },
      { id: 3, source: 1, target: 3, weight: 34.0, diameter_um: 1.10, distance_um: 320.0, delay_ms: 0.55 },
    ],
    stimuli: {
      1: { target_neuron_id: 1, waveform: 'PulseTrain', amplitude_pa: 32.0, frequency_hz: 50.0, duty_cycle: 0.65, phase_deg: 0.0, active: true },
    },
    outputs: {
      3: { target_neuron_id: 3, mode: 'SpikeCount', window_ms: 50.0, threshold: 2.0 },
    },
  },
  {
    id: 'demo_disinhibition',
    name: 'Disinhibitory Logic Switch (#1 ⊣ #2 ⊣ #3)',
    shortLabel: 'Disinhibition Switch',
    description: 'Demonstrates cortical disinhibition: Neuron #1 inhibits the tonic brake #2, releasing Pacemaker #3 to fire.',
    howItWorks: [
      '1. Neuron #2 (Inhibitory) receives tonic drive and continuously suppresses Pacemaker #3 (#2 ⊣ #3).',
      '2. When #1 (Inhibitory) fires, #1 ⊣ #2 shuts off #2, freeing #3 to burst (double-negative = excitation).',
      '3. Try muting #1 in Inspector → Input Stimulus to watch #2 silence #3!',
    ],
    nodes: [
      { id: 1, type: 'Inhibitory', position: [-38, 0, 0], izhikevich: { ...DEFAULT_IZHIKEVICH.Inhibitory }, chemical: { ...DEFAULT_CHEM } },
      { id: 2, type: 'Inhibitory', position: [0, 0, 0], izhikevich: { ...DEFAULT_IZHIKEVICH.Inhibitory }, chemical: { ...DEFAULT_CHEM } },
      { id: 3, type: 'Pacemaker', position: [38, 0, 0], izhikevich: { ...DEFAULT_IZHIKEVICH.Pacemaker }, chemical: { ...DEFAULT_CHEM } },
    ],
    edges: [
      { id: 1, source: 1, target: 2, weight: 32.0, diameter_um: 0.70, distance_um: 190.0, delay_ms: 0.65 },
      { id: 2, source: 2, target: 3, weight: 34.0, diameter_um: 0.70, distance_um: 190.0, delay_ms: 0.65 },
    ],
    stimuli: {
      1: { target_neuron_id: 1, waveform: 'PulseTrain', amplitude_pa: 30.0, frequency_hz: 45.0, duty_cycle: 0.55, phase_deg: 0.0, active: true },
      2: { target_neuron_id: 2, waveform: 'DCCurrent', amplitude_pa: 14.0, frequency_hz: 40.0, duty_cycle: 0.5, phase_deg: 0.0, active: true },
    },
    outputs: {
      3: { target_neuron_id: 3, mode: 'SpikeCount', window_ms: 50.0, threshold: 2.0 },
    },
  },
  {
    id: 'demo_reverberatory_loop',
    name: 'Reverberatory Memory Ring (#1 → #2 → #3 → #1)',
    shortLabel: 'Memory Ring Loop',
    description: 'Closed recurrent excitatory loop that circulates spikes around the ring and locks into a deep cooperative attractor.',
    howItWorks: [
      '1. Initial trigger pulse on #1 ignites a wave around #1 → #2 → #3 → #1.',
      '2. Arrowheads clearly show the clockwise feedback path (#3 → #1) sustaining working-memory activity.',
      '3. Cooperative co-firing produces strong positive Hebbian correlations (w_ij > 0) and deep HFY minimum energy.',
    ],
    nodes: [
      { id: 1, type: 'Excitatory', position: [-30, 0, -18], izhikevich: { ...DEFAULT_IZHIKEVICH.Excitatory }, chemical: { ...DEFAULT_CHEM } },
      { id: 2, type: 'Excitatory', position: [30, 0, -18], izhikevich: { ...DEFAULT_IZHIKEVICH.Excitatory }, chemical: { ...DEFAULT_CHEM } },
      { id: 3, type: 'Excitatory', position: [0, 0, 28], izhikevich: { ...DEFAULT_IZHIKEVICH.Excitatory }, chemical: { ...DEFAULT_CHEM } },
    ],
    edges: [
      { id: 1, source: 1, target: 2, weight: 28.0, diameter_um: 0.65, distance_um: 300.0, delay_ms: 1.20 },
      { id: 2, source: 2, target: 3, weight: 28.0, diameter_um: 0.65, distance_um: 270.0, delay_ms: 1.20 },
      { id: 3, source: 3, target: 1, weight: 26.0, diameter_um: 0.65, distance_um: 270.0, delay_ms: 1.20 },
      { id: 4, source: 1, target: 3, weight: 18.0, diameter_um: 0.60, distance_um: 270.0, delay_ms: 1.50 },
    ],
    stimuli: {
      1: { target_neuron_id: 1, waveform: 'PulseTrain', amplitude_pa: 24.0, frequency_hz: 30.0, duty_cycle: 0.45, phase_deg: 0.0, active: true },
    },
    outputs: {
      3: { target_neuron_id: 3, mode: 'SpikeCount', window_ms: 50.0, threshold: 2.0 },
    },
  },
];

const DEFAULT_DEMO = CIRCUIT_DEMOS[0];
const INITIAL_NODES: NodeData[] = DEFAULT_DEMO.nodes;
const INITIAL_EDGES: EdgeData[] = DEFAULT_DEMO.edges;
const INITIAL_STIMULI: Record<number, StimulusData> = DEFAULT_DEMO.stimuli;

const INITIAL_HOPFIELD_CONFIG: HopfieldConfig = {
  eval_duration_ms: 160.0,
  bin_window_ms: 20.0,
  beta_inverse_temp: 2.0,
  hebbian_blend: 0.50,
  learning_rate: 0.25,
  apply_optimized_weights: false,
};

const INITIAL_HOPFIELD_RESULT = evaluateHopfieldLocally(
  INITIAL_NODES,
  INITIAL_EDGES,
  INITIAL_STIMULI,
  INITIAL_HOPFIELD_CONFIG
);

export const useCircuitStore = create<CircuitState>((set, get) => ({
  nodes: INITIAL_NODES,
  edges: INITIAL_EDGES,
  stimuli: INITIAL_STIMULI,
  outputs: DEFAULT_DEMO.outputs,
  activeDemoId: DEFAULT_DEMO.id,

  selectedNodeId: 1,
  selectedEdgeId: null,
  toolMode: 'select',
  wireSourceNodeId: null,
  activeRightTab: 'hopfield',

  isPlaying: true,
  simSpeed: 1.0,
  dtMs: 0.01,
  isConnected: false,

  latestTelemetry: {
    type: 'TELEMETRY',
    time_ms: 50.0,
    step_count: 5000,
    dt_ms: 0.01,
    active_spikes_count: 2,
    spiked_indices: [],
    voltages: [-52.4, -58.1, -64.2, -55.0],
    transmitters: [1.35, 0.85, 0.15, 0.72],
    glucose: [0.88, 0.91, 0.96, 0.90],
    goldman_mv: [-68.4, -68.8, -69.2, -68.9],
    theta: [1.32, 1.31, 1.30, 1.31],
    na_in: [13.1, 12.6, 12.1, 12.5],
    k_out: [4.9, 4.5, 4.1, 4.4],
    p_k: [1.18, 1.10, 1.01, 1.08],
    p_na: [0.06, 0.055, 0.05, 0.055],
    p_cl: [0.09, 0.095, 0.10, 0.095],
    hopfield_energy: INITIAL_HOPFIELD_RESULT.current_hopfield_energy,
    metabolic_power: 0.14,
    output_decisions: [
      { target_neuron_id: 4, raw_value: 2.0, firing_rate_hz: 35.0, boolean_decision: true, total_spikes: 4 }
    ],
  },
  voltageHistory: {
    1: generateDefaultVoltageTrace(0, 14.0),
    2: generateDefaultVoltageTrace(4, 11.0),
    3: generateDefaultVoltageTrace(8, 8.0),
    4: generateDefaultVoltageTrace(10, 10.5),
  },
  energyHistory: {
    times: INITIAL_HOPFIELD_RESULT.energy_trajectory_times_ms,
    hopfield: INITIAL_HOPFIELD_RESULT.energy_trajectory_values,
    metabolic: INITIAL_HOPFIELD_RESULT.energy_trajectory_times_ms.map(() => 0.14),
  },

  hopfieldConfig: INITIAL_HOPFIELD_CONFIG,
  hopfieldResult: INITIAL_HOPFIELD_RESULT,
  isRunningHopfield: false,
  showHopfieldOverlay: true,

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

  loadPresetDemo: (demoId) => {
    const preset = CIRCUIT_DEMOS.find(d => d.id === demoId);
    if (!preset) return;
    const nodesCopy = preset.nodes.map(n => ({
      ...n,
      position: [...n.position] as [number, number, number],
      izhikevich: { ...n.izhikevich },
      chemical: { ...n.chemical },
    }));
    const edgesCopy = preset.edges.map(e => ({ ...e }));
    const stimuliCopy: Record<number, StimulusData> = {};
    for (const [k, s] of Object.entries(preset.stimuli)) {
      stimuliCopy[Number(k)] = { ...s };
    }
    const outputsCopy: Record<number, OutputRuleData> = {};
    for (const [k, o] of Object.entries(preset.outputs)) {
      outputsCopy[Number(k)] = { ...o };
    }

    set({
      activeDemoId: preset.id,
      nodes: nodesCopy,
      edges: edgesCopy,
      stimuli: stimuliCopy,
      outputs: outputsCopy,
      selectedNodeId: nodesCopy[0]?.id ?? null,
      selectedEdgeId: null,
      toolMode: 'select',
      wireSourceNodeId: null,
      isPlaying: true,
      voltageHistory: {},
      energyHistory: { times: [], hopfield: [], metabolic: [] },
    });

    if (simClient.isConnected()) {
      simClient.simControl('CLEAR_ALL');
      for (const n of nodesCopy) simClient.placeNeuron(n);
      for (const e of edgesCopy) simClient.connectEdge(e);
      for (const s of Object.values(stimuliCopy)) simClient.setStimulus(s);
      for (const o of Object.values(outputsCopy)) simClient.setOutputRule(o);
      simClient.setTimestep(get().dtMs);
      simClient.simControl('PLAY', get().simSpeed);
    }

    get().runHopfieldAnalysis(false);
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
    set({
      isPlaying: false,
      voltageHistory: {},
      energyHistory: { times: [], hopfield: [], metabolic: [] },
    });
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
      energyHistory: { times: [], hopfield: [], metabolic: [] },
      hopfieldResult: null,
    });
    simClient.simControl('CLEAR_ALL');
  },

  setSimSpeed: (speed) => {
    set({ simSpeed: speed });
    if (get().isPlaying) {
      simClient.simControl('PLAY', speed);
    }
  },

  updateHopfieldConfig: (partial) => {
    set({ hopfieldConfig: { ...get().hopfieldConfig, ...partial } });
  },

  runHopfieldAnalysis: (applyOptimization = false) => {
    const { nodes, edges, stimuli, hopfieldConfig } = get();
    const cfg: HopfieldConfig = { ...hopfieldConfig, apply_optimized_weights: applyOptimization };
    set({ isRunningHopfield: true, activeRightTab: 'hopfield', hopfieldConfig: cfg });

    if (simClient.isConnected()) {
      simClient.runHopfieldHFY(cfg);
    } else {
      const localResult = evaluateHopfieldLocally(nodes, edges, stimuli, cfg);
      get().setHopfieldResult(localResult);
    }
  },

  setHopfieldResult: (result) => {
    let nextEdges = get().edges;
    if (result.weights_updated && result.edge_stats.length > 0) {
      const recMap = new Map<number, number>();
      for (const es of result.edge_stats) {
        recMap.set(es.edge_id, es.recommended_weight);
      }
      nextEdges = nextEdges.map(e => {
        const recW = recMap.get(e.id);
        return recW !== undefined ? { ...e, weight: recW } : e;
      });
    }
    set({
      edges: nextEdges,
      hopfieldResult: result,
      isRunningHopfield: false,
      showHopfieldOverlay: true,
    });
  },

  setShowHopfieldOverlay: (show) => {
    set({ showHopfieldOverlay: show });
  },

  stampMotif: (motif, centerPos = [0, 0, 0]) => {
    const currNodes = get().nodes;
    const currEdges = get().edges;
    let nextNodeId = currNodes.length > 0 ? Math.max(...currNodes.map(n => n.id)) + 1 : 1;
    let nextEdgeId = currEdges.length > 0 ? Math.max(...currEdges.map(e => e.id)) + 1 : 1;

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
    const { nodes, edges, hopfieldResult, motifs } = get();
    if (nodes.length === 0) return;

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

    let hfy_summary: { mean_hfy_energy: number; energy_efficiency: number } | undefined;
    if (hopfieldResult) {
      const meanGlc = hopfieldResult.node_stats.length > 0
        ? hopfieldResult.node_stats.reduce((acc, ns) => acc + ns.mean_glucose, 0) / hopfieldResult.node_stats.length
        : 1.0;
      hfy_summary = {
        mean_hfy_energy: Number(hopfieldResult.current_hfy_energy.toFixed(2)),
        energy_efficiency: Number(meanGlc.toFixed(2)),
      };
    }

    const newMotif: MotifTemplate = {
      id: `custom_${Date.now()}`,
      name: name.trim() || 'Custom Motif',
      category,
      description: description.trim() || `${nodes.length} neurons, ${edges.length} synapses`,
      nodes: motifNodes,
      edges: motifEdges,
      hfy_summary,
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
    const prevTelemetry = get().latestTelemetry;
    const prevVoltageHistory = get().voltageHistory;
    const nodes = get().nodes;

    const isInitialEmpty = nodes.some(
      n => !prevVoltageHistory[n.id] || prevVoltageHistory[n.id].values.length === 0
    );
    const hasStepped = !prevTelemetry || frame.step_count !== prevTelemetry.step_count;

    if (!hasStepped && !isInitialEmpty) {
      set({ latestTelemetry: frame });
      return;
    }

    const history: Record<number, { times: number[]; values: number[] }> = {};
    for (let i = 0; i < nodes.length; ++i) {
      const nid = nodes[i].id;
      const v = frame.voltages[i] ?? -65.0;
      const prevNodeHist = prevVoltageHistory[nid];
      const nextTimes = prevNodeHist ? [...prevNodeHist.times, frame.time_ms] : [frame.time_ms];
      const nextValues = prevNodeHist ? [...prevNodeHist.values, v] : [v];
      if (nextTimes.length > 150) {
        nextTimes.splice(0, nextTimes.length - 150);
        nextValues.splice(0, nextValues.length - 150);
      }
      history[nid] = { times: nextTimes, values: nextValues };
    }

    const prevE = get().energyHistory;
    const times = [...prevE.times, frame.time_ms];
    const hopfield = [...prevE.hopfield, frame.hopfield_energy ?? 0.0];
    const metabolic = [...prevE.metabolic, frame.metabolic_power ?? 0.0];
    if (times.length > 150) {
      times.splice(0, times.length - 150);
      hopfield.splice(0, hopfield.length - 150);
      metabolic.splice(0, metabolic.length - 150);
    }

    set({
      latestTelemetry: frame,
      voltageHistory: history,
      energyHistory: { times, hopfield, metabolic },
    });
  },

  loadCircuit: (circuitJson) => {
    simClient.importCircuit(circuitJson);
  }
}));

// Connect simulation client events to store
simClient.onStatus((connected) => {
  useCircuitStore.getState().setConnected(connected);
  if (connected) {
    const state = useCircuitStore.getState();
    simClient.simControl('CLEAR_ALL');
    for (const n of state.nodes) simClient.placeNeuron(n);
    for (const e of state.edges) simClient.connectEdge(e);
    for (const s of Object.values(state.stimuli)) simClient.setStimulus(s);
    for (const o of Object.values(state.outputs)) simClient.setOutputRule(o);
    simClient.setTimestep(state.dtMs);
    if (state.isPlaying) {
      simClient.simControl('PLAY', state.simSpeed);
    }
    state.runHopfieldAnalysis(false);
  }
});

simClient.onTelemetry((frame) => {
  useCircuitStore.getState().ingestTelemetry(frame);
});

simClient.onHopfield((result) => {
  useCircuitStore.getState().setHopfieldResult(result);
});
