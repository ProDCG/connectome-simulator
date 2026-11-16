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
    float q_release{1.0f};            // Quantal transmitter released per spike
    float kd_saturation{2.0f};        // Half-saturation constant (Hill equation)
    float hill_coeff{2.0f};           // Hill exponent for receptor saturation
    float glc_max{1.0f};              // Baseline maximum glucose / nutrient saturation (normalized)
    float glc_replenish_rate{0.05f};  // Replenishment rate back to glc_max (1/ms)
    float glc_cost_per_spike{0.06f};  // Metabolic glucose consumed per action potential
    float glc_crit{0.15f};            // Critical threshold below which neuron starves

    // Goldman-Hodgkin-Katz (GHK) Ion Concentrations (mM) & Relative Permeabilities
    float k_in_init{140.0f};          // Intracellular [K+] (mM)
    float k_out_init{4.0f};           // Extracellular [K+] (mM)
    float na_in_init{12.0f};          // Intracellular [Na+] (mM)
    float na_out_init{145.0f};        // Extracellular [Na+] (mM)
    float cl_in_init{4.0f};           // Intracellular [Cl-] (mM)
    float cl_out_init{110.0f};        // Extracellular [Cl-] (mM)

    float p_k_base{1.00f};            // Baseline membrane permeability to K+
    float p_na_base{0.05f};           // Baseline membrane permeability to Na+
    float p_cl_base{0.10f};           // Baseline membrane permeability to Cl-

    float delta_na_spike{1.2f};       // [Na+] influx per action potential (mM)
    float delta_k_spike{1.2f};        // [K+] efflux per action potential (mM)
    float delta_cl_spike{0.2f};       // [Cl-] influx per action potential (mM)
    float pump_rate{0.08f};           // Glucose-driven Na+/K+-ATPase pump recovery rate (1/ms)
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

    // Fast Electrical Step (e.g., 0.01 - 0.05 ms) - SIMD Vectorized Euler integration
    void integrate_electrical(float dt);

    // Slow Chemical & Ion-Pump Step (e.g., 0.5 - 1.0 ms) - Clearance, ATPase recovery & Goldman update
    void integrate_chemical(float dt_chem);

    // Spike-triggered transmitter release, glucose cost, and ion/permeability shifts
    void on_neuron_spiked(size_t dense_idx);

    // Goldman-Hodgkin-Katz equation (27 mV * ln((P_K[K]out + P_Na[Na]out + P_Cl[Cl]in) / ...))
    static float compute_goldman_mV(
        float p_k, float p_na, float p_cl,
        float k_in, float k_out,
        float na_in, float na_out,
        float cl_in, float cl_out
    ) noexcept;

    // Dynamic Hopfield threshold theta_i derived from Goldman potential and nutrient saturation
    static float compute_hopfield_theta(
        float goldman_mv,
        float glc_saturation
    ) noexcept;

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
    std::span<float> C_glc_mut() noexcept { return {C_glc_.data(), count_}; }
    std::span<const float> metabolic_gate() const noexcept { return {metabolic_gate_.data(), count_}; }
    std::span<const float> receptor_gain() const noexcept { return {receptor_gain_.data(), count_}; }

    // Goldman Ion, Permeability & Threshold Accessors
    std::span<const float> K_in() const noexcept { return {K_in_.data(), count_}; }
    std::span<const float> K_out() const noexcept { return {K_out_.data(), count_}; }
    std::span<const float> Na_in() const noexcept { return {Na_in_.data(), count_}; }
    std::span<const float> Na_out() const noexcept { return {Na_out_.data(), count_}; }
    std::span<const float> Cl_in() const noexcept { return {Cl_in_.data(), count_}; }
    std::span<const float> Cl_out() const noexcept { return {Cl_out_.data(), count_}; }
    std::span<const float> P_K() const noexcept { return {P_K_.data(), count_}; }
    std::span<const float> P_Na() const noexcept { return {P_Na_.data(), count_}; }
    std::span<const float> P_Cl() const noexcept { return {P_Cl_.data(), count_}; }
    std::span<const float> goldman_mV() const noexcept { return {goldman_mV_.data(), count_}; }
    std::span<const float> theta() const noexcept { return {theta_.data(), count_}; }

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
    AlignedVector<float> receptor_gain_;  // [1..2] saturation gain multiplier

    // --- GOLDMAN ION GRADIENTS, PERMEABILITIES & THRESHOLD ---
    AlignedVector<float> K_in_;
    AlignedVector<float> K_out_;
    AlignedVector<float> Na_in_;
    AlignedVector<float> Na_out_;
    AlignedVector<float> Cl_in_;
    AlignedVector<float> Cl_out_;
    AlignedVector<float> P_K_;
    AlignedVector<float> P_Na_;
    AlignedVector<float> P_Cl_;
    AlignedVector<float> goldman_mV_;     // Resting/threshold potential E_rest (mV)
    AlignedVector<float> theta_;          // Dynamic Hopfield threshold theta_i

    // --- PARAMETERS & CONFIGURATION ---
    AlignedVector<IzhikevichParams> izh_params_;
    AlignedVector<LocalChemParams> chem_params_;
    AlignedVector<NeuronType> types_;

    // --- COLD SPATIAL DATA ---
    std::vector<Vec3f> positions_;
};

} // namespace neuro
