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
  k_in_init: number;
  k_out_init: number;
  na_in_init: number;
  na_out_init: number;
  cl_in_init: number;
  cl_out_init: number;
  p_k_base: number;
  p_na_base: number;
  p_cl_base: number;
  delta_na_spike: number;
  delta_k_spike: number;
  delta_cl_spike: number;
  pump_rate: number;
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
  goldman_mv?: number[];
  theta?: number[];
  na_in?: number[];
  k_out?: number[];
  p_k?: number[];
  p_na?: number[];
  p_cl?: number[];
  hopfield_energy?: number;
  metabolic_power?: number;
  output_decisions: OutputDecision[];
}

export interface HopfieldConfig {
  eval_duration_ms: number;
  bin_window_ms: number;
  beta_inverse_temp: number;
  hebbian_blend: number;
  learning_rate: number;
  apply_optimized_weights: boolean;
}

export interface AttractorState {
  state_index: number;
  pattern: number[];
  hopfield_energy: number;
  hfy_energy: number;
  basin_fraction: number;
  is_global_minimum: boolean;
}

export interface EnergySweepPoint {
  nutrient_saturation: number;
  stimulus_amplitude_pa: number;
  mean_hfy_energy: number;
  metabolic_cost: number;
  mean_theta: number;
  mean_goldman_mv: number;
  firing_rate_hz: number;
}

export interface NodeGoldmanStats {
  node_id: number;
  mean_goldman_mv: number;
  min_goldman_mv: number;
  max_goldman_mv: number;
  mean_theta: number;
  na_in_mm: number;
  k_out_mm: number;
  p_k: number;
  p_na: number;
  p_cl: number;
  mean_firing_rate_hz: number;
  mean_glucose: number;
  metabolic_energy_used: number;
}

export interface EdgeHebbianStats {
  edge_id: number;
  source_id: number;
  target_id: number;
  current_weight: number;
  hebbian_correlation: number;
  recommended_weight: number;
  energy_contribution: number;
}

export interface HopfieldResult {
  type: 'HOPFIELD_HFY_RESULT';
  wall_time_ms: number;
  num_bins_evaluated: number;
  current_hopfield_energy: number;
  current_hfy_energy: number;
  optimal_hfy_energy: number;
  energy_reduction_pct: number;
  node_ids: number[];
  hebbian_matrix: number[];
  coupling_matrix: number[];
  energy_trajectory_times_ms: number[];
  energy_trajectory_values: number[];
  attractors: AttractorState[];
  nutrient_stimulus_sweep: EnergySweepPoint[];
  node_stats: NodeGoldmanStats[];
  edge_stats: EdgeHebbianStats[];
  weights_updated: boolean;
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
  hfy_summary?: {
    mean_hfy_energy: number;
    energy_efficiency: number;
  };
}
