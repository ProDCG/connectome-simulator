export type NeuronType = 'Excitatory' | 'Inhibitory' | 'Pacemaker';

export type StimulusWaveform = 'None' | 'DCCurrent' | 'PulseTrain' | 'PoissonSpikes' | 'SineWave';

export type OutputDecodeMode = 'SpikeCount' | 'FiringRateHz' | 'FirstSpikeLatency';

export type MotifCategory =
  | 'Feedforward'
  | 'Feedback / Oscillator'
  | 'Inhibition / Gating'
  | 'Logic Gate'
  | 'Custom';

export interface IzhikevichParams {
  a: number;
  b: number;
  c: number;
  d: number;
  v_init: number;
  u_init: number;
}

export interface LocalChemParams {
  tau_clearance_ms: number;
  q_release: number;
  kd_saturation: number;
  hill_coeff: number;
  glc_max: number;
  glc_replenish_rate: number;
  glc_cost_per_spike: number;
  glc_crit: number;
}

export interface NodeData {
  id: number;
  type: NeuronType;
  position: [number, number, number];
  izhikevich: IzhikevichParams;
  chemical: LocalChemParams;
}

export interface EdgeData {
  id: number;
  source: number;
  target: number;
  weight: number;
  delay_ms: number;
  diameter_um?: number;
  distance_um?: number;
}

export interface StimulusData {
  target_neuron_id: number;
  waveform: StimulusWaveform;
  amplitude_pa: number;
  frequency_hz: number;
  duty_cycle: number;
  phase_deg: number;
  active: boolean;
}

export interface OutputRuleData {
  target_neuron_id: number;
  mode: OutputDecodeMode;
  window_ms: number;
  threshold: number;
}

export interface OutputDecision {
  target_neuron_id: number;
  raw_value: number;
  firing_rate_hz: number;
  boolean_decision: boolean;
  total_spikes: number;
}

export interface TelemetryFrame {
  type: 'TELEMETRY';
  time_ms: number;
  step_count: number;
  dt_ms?: number;
  active_spikes_count: number;
  spiked_indices: number[];
  voltages: number[];
  transmitters: number[];
  glucose: number[];
  output_decisions: OutputDecision[];
}

export interface MonteCarloConfig {
  num_trials: number;
  auto_calibrate?: boolean;
  confidence?: number;
  error_margin?: number;
  trial_duration_ms: number;
  causal_window_ms: number;
  weight_sigma: number;
  diameter_mean_um: number;
  diameter_sigma: number;
  chem_jitter: number;
  v_noise_std: number;
}

export interface EdgeMarkovStats {
  edge_id: number;
  source_id: number;
  target_id: number;
  distance_um?: number;
  transition_probability: number;
  mean_sampled_diameter_um?: number;
  std_sampled_diameter_um?: number;
  mean_sampled_weight: number;
  std_sampled_weight: number;
  mean_sampled_delay_ms: number;
  std_sampled_delay_ms: number;
  mean_latency_ms: number;
}

export interface NodeMarkovStats {
  node_id: number;
  firing_probability: number;
  mean_firing_rate_hz: number;
  mean_glucose_min: number;
  starvation_probability: number;
}

export interface MonteCarloResult {
  type: 'MONTE_CARLO_RESULT';
  num_trials: number;
  recommended_trials?: number;
  trial_duration_ms: number;
  wall_time_ms: number;
  node_ids: number[];
  transition_matrix: number[];
  edge_stats: EdgeMarkovStats[];
  node_stats: NodeMarkovStats[];
}

export interface MotifTemplate {
  id: string;
  name: string;
  category: MotifCategory;
  description: string;
  nodes: Array<{
    rel_id: number;
    type: NeuronType;
    offset: [number, number, number];
  }>;
  edges: Array<{
    source_rel: number;
    target_rel: number;
    weight: number;
    delay_ms: number;
  }>;
  markov_summary?: {
    mean_edge_prob: number;
    reliability_score: number;
  };
}
