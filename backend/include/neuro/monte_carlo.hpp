#pragma once

#include "neuro/session.hpp"
#include <vector>
#include <cstdint>

namespace neuro {

struct MonteCarloConfig {
    uint32_t num_trials{100};        // If 0 or auto_calibrate is true, dynamically calibrated
    bool auto_calibrate{false};      // If true, calculates required trials based on statistical bounds
    float confidence{0.95f};         // Confidence level (e.g., 0.90, 0.95, 0.99)
    float error_margin{0.05f};       // Margin of error (e.g., 0.05 for +/- 5%)
    float trial_duration_ms{100.0f};
    float causal_window_ms{15.0f};   // Window Δt after spike_i to attribute spike_j
    float weight_sigma{0.40f};       // Log-normal sigma for quantal Q*P*N synaptic weight resampling
    float diameter_mean_um{0.60f};   // Mean unmyelinated axon diameter (um)
    float diameter_sigma{0.25f};     // Log-normal sigma for axon diameter resampling
    float chem_jitter{0.20f};        // +/- fractional jitter on chemical & metabolic parameters
    float v_noise_std{1.5f};         // Initial membrane potential variance (mV)
};

struct EdgeMarkovStats {
    uint32_t edge_id{0};
    uint32_t source_id{0};
    uint32_t target_id{0};
    float distance_um{0.0f};            // Euclidean physical axon distance
    float transition_probability{0.0f}; // P(j fires in [t, t+W] | i fires at t)
    float mean_sampled_diameter_um{0.0f};
    float std_sampled_diameter_um{0.0f};
    float mean_sampled_weight{0.0f};
    float std_sampled_weight{0.0f};
    float mean_sampled_delay_ms{0.0f};
    float std_sampled_delay_ms{0.0f};
    float mean_latency_ms{0.0f};
};

struct NodeMarkovStats {
    uint32_t node_id{0};
    float firing_probability{0.0f};     // Fraction of trials where neuron spiked at least once
    float mean_firing_rate_hz{0.0f};
    float mean_glucose_min{1.0f};       // Minimum glucose level reached across trials
    float starvation_probability{0.0f}; // Probability of hitting metabolic gate < 0.5
};

struct MonteCarloResult {
    uint32_t num_trials{0};
    uint32_t recommended_trials{0};
    float trial_duration_ms{0.0f};
    double wall_time_ms{0.0};
    std::vector<uint32_t> node_ids;
    // Flattened N x N transition matrix: P(col fires | row fires)
    std::vector<float> transition_matrix;
    std::vector<EdgeMarkovStats> edge_stats;
    std::vector<NodeMarkovStats> node_stats;
};

class MonteCarloAnalyzer {
public:
    static uint32_t calculate_required_simulations(
        size_t num_neurons,
        size_t num_edges,
        float confidence = 0.95f,
        float error_margin = 0.05f
    );

    static MonteCarloResult run(
        const std::vector<NodeDescriptor>& nodes,
        const std::vector<EdgeDescriptor>& edges,
        const std::vector<StimulusChannel>& stimuli_dense,
        const MonteCarloConfig& config,
        float dt_ms = 0.01f,
        float dt_chem_ms = 0.5f
    );
};

} // namespace neuro
