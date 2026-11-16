#pragma once

#include "neuro/session.hpp"
#include <vector>
#include <cstdint>

namespace neuro {

struct HopfieldConfig {
    float eval_duration_ms{120.0f};      // Simulation duration for trajectory & Hebbian sampling
    float bin_window_ms{15.0f};          // Temporal bin width for binary state sigma_i in {0, 1}
    float beta_inverse_temp{2.0f};       // Inverse temperature beta for HFY Log-Sum-Exp potential
    float hebbian_blend{0.50f};          // Blend [0..1] between structural weights and Hebbian w_ij
    float learning_rate{0.25f};          // Step size for energy-minimal weight optimization
    bool apply_optimized_weights{false}; // If true, writes recommended weights back to circuit
};

struct AttractorState {
    uint32_t state_index{0};
    std::vector<uint8_t> pattern;
    float hopfield_energy{0.0f};
    float hfy_energy{0.0f};
    float basin_fraction{0.0f};
    bool is_global_minimum{false};
};

struct EnergySweepPoint {
    float nutrient_saturation{1.0f};
    float stimulus_amplitude_pa{0.0f};
    float mean_hfy_energy{0.0f};
    float metabolic_cost{0.0f};
    float mean_theta{0.0f};
    float mean_goldman_mv{-69.28f};
    float firing_rate_hz{0.0f};
};

struct NodeGoldmanStats {
    uint32_t node_id{0};
    float mean_goldman_mv{-69.28f};
    float min_goldman_mv{-69.28f};
    float max_goldman_mv{-69.28f};
    float mean_theta{1.28f};
    float na_in_mm{12.0f};
    float k_out_mm{4.0f};
    float p_k{1.00f};
    float p_na{0.05f};
    float p_cl{0.10f};
    float mean_firing_rate_hz{0.0f};
    float mean_glucose{1.0f};
    float metabolic_energy_used{0.0f};
};

struct EdgeHebbianStats {
    uint32_t edge_id{0};
    uint32_t source_id{0};
    uint32_t target_id{0};
    float current_weight{0.0f};
    float hebbian_correlation{0.0f};
    float recommended_weight{0.0f};
    float energy_contribution{0.0f};
};

struct HopfieldResult {
    double wall_time_ms{0.0};
    uint32_t num_bins_evaluated{0};
    float current_hopfield_energy{0.0f};
    float current_hfy_energy{0.0f};
    float optimal_hfy_energy{0.0f};
    float energy_reduction_pct{0.0f};

    std::vector<uint32_t> node_ids;
    std::vector<float> hebbian_matrix;      // Flattened N x N pairwise correlation w_ij in [-1, 1]
    std::vector<float> coupling_matrix;     // Flattened N x N effective HFY coupling W_ij
    std::vector<float> energy_trajectory_times_ms;
    std::vector<float> energy_trajectory_values;

    std::vector<AttractorState> attractors;
    std::vector<EnergySweepPoint> nutrient_stimulus_sweep;
    std::vector<NodeGoldmanStats> node_stats;
    std::vector<EdgeHebbianStats> edge_stats;
    bool weights_updated{false};
};

class HopfieldHFYAnalyzer {
public:
    static float compute_hopfield_energy(
        size_t num_neurons,
        const uint8_t* binary_states,
        const float* coupling_matrix,
        const float* theta,
        const float* ext_drive = nullptr
    ) noexcept;

    static float compute_hfy_energy(
        size_t num_neurons,
        const uint8_t* binary_states,
        const float* coupling_matrix,
        const float* theta,
        const float* glc_levels,
        const float* ext_drive,
        const std::vector<std::vector<uint8_t>>& stored_patterns,
        float beta
    ) noexcept;

    static HopfieldResult run(
        const std::vector<NodeDescriptor>& nodes,
        const std::vector<EdgeDescriptor>& edges,
        const std::vector<StimulusChannel>& stimuli_dense,
        const HopfieldConfig& config,
        float dt_ms = 0.05f,
        float dt_chem_ms = 0.5f
    );
};

} // namespace neuro
