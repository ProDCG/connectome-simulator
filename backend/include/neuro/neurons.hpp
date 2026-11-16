#pragma once

#include "neuro/types.hpp"
#include <cstddef>
#include <span>
#include <vector>

namespace neuro {

struct IzhikevichParams {
    float a{0.02f};   // Time scale of recovery variable u
    float b{0.20f};   // Sensitivity of u to subthreshold fluctuations of v
    float c{-65.0f};  // After-spike reset potential of v (mV)
    float d{8.0f};    // After-spike reset increment of u
    float v_init{-65.0f};
    float u_init{-13.0f};
};

struct LocalChemParams {
    float tau_clearance_ms{3.0f};     // Local neurotransmitter reuptake time constant
    float q_release{1.0f};             // Quantal transmitter released per spike
    float kd_saturation{2.0f};        // Half-saturation constant (Hill equation)
    float hill_coeff{2.0f};           // Hill exponent for receptor saturation
    float glc_max{1.0f};              // Baseline maximum glucose level (normalized)
    float glc_replenish_rate{0.05f};   // Replenishment rate back to glc_max (1/ms)
    float glc_cost_per_spike{0.06f};   // Metabolic glucose consumed per action potential
    float glc_crit{0.15f};            // Critical threshold below which neuron starves
};

class NeuronPopulation {
public:
    explicit NeuronPopulation(size_t reserve_capacity = 1024);

    size_t size() const noexcept { return count_; }
    void clear() noexcept;

    size_t add_neuron(
        NeuronType type,
        const IzhikevichParams& izh,
        const LocalChemParams& chem,
        Vec3f pos
    );

    void remove_neuron(size_t dense_idx);

    // Fast Electrical Step (e.g., 0.05 ms) - SIMD Vectorized Euler integration
    void integrate_electrical(float dt);

    // Slow Chemical Step (e.g., 1.0 ms) - Transmitter clearance & glucose recovery
    void integrate_chemical(float dt_chem);

    // Spike-triggered chemical release & energy consumption
    void on_neuron_spiked(size_t dense_idx);

    // Accessors (Span for safe zero-copy access)
    std::span<float> v() noexcept { return {v_.data(), count_}; }
    std::span<const float> v() const noexcept { return {v_.data(), count_}; }

    std::span<float> u() noexcept { return {u_.data(), count_}; }
    std::span<const float> u() const noexcept { return {u_.data(), count_}; }

    std::span<float> I_syn() noexcept { return {I_syn_.data(), count_}; }
    std::span<float> I_ext() noexcept { return {I_ext_.data(), count_}; }
    std::span<float> I_base() noexcept { return {I_base_.data(), count_}; }

    std::span<const uint8_t> spiked() const noexcept { return {spiked_.data(), count_}; }

    // Chemical & Metabolic Accessors
    std::span<const float> C_trans() const noexcept { return {C_trans_.data(), count_}; }
    std::span<const float> C_glc() const noexcept { return {C_glc_.data(), count_}; }
    std::span<const float> metabolic_gate() const noexcept { return {metabolic_gate_.data(), count_}; }
    std::span<const float> receptor_gain() const noexcept { return {receptor_gain_.data(), count_}; }

    // Parameters & Metadata Accessors
    std::span<IzhikevichParams> izh_params() noexcept { return {izh_params_.data(), count_}; }
    std::span<const IzhikevichParams> izh_params() const noexcept { return {izh_params_.data(), count_}; }

    std::span<LocalChemParams> chem_params() noexcept { return {chem_params_.data(), count_}; }
    std::span<const LocalChemParams> chem_params() const noexcept { return {chem_params_.data(), count_}; }

    std::span<NeuronType> types() noexcept { return {types_.data(), count_}; }
    std::span<const NeuronType> types() const noexcept { return {types_.data(), count_}; }

    std::span<Vec3f> positions() noexcept { return {positions_.data(), count_}; }
    std::span<const Vec3f> positions() const noexcept { return {positions_.data(), count_}; }

private:
    size_t count_{0};

    // --- HOT ELECTRICAL DATA (L1 Data Cache Residency) ---
    AlignedVector<float> v_;
    AlignedVector<float> u_;
    AlignedVector<float> I_syn_;
    AlignedVector<float> I_ext_;
    AlignedVector<float> I_base_;
    AlignedVector<uint8_t> spiked_;

    // --- HOT/WARM CHEMICAL & METABOLIC DATA ---
    AlignedVector<float> C_trans_;        // Local transmitter concentration
    AlignedVector<float> C_glc_;          // Local glucose energy level [0..1]
    AlignedVector<float> metabolic_gate_; // [0..1] gating multiplier
    AlignedVector<float> receptor_gain_;  // [0..1] saturation gain multiplier

    // --- PARAMETERS & CONFIGURATION ---
    AlignedVector<IzhikevichParams> izh_params_;
    AlignedVector<LocalChemParams> chem_params_;
    AlignedVector<NeuronType> types_;

    // --- COLD SPATIAL DATA ---
    std::vector<Vec3f> positions_;
};

} // namespace neuro
