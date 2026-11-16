#include "neuro/neurons.hpp"
#include <cmath>
#include <algorithm>

namespace neuro {

NeuronPopulation::NeuronPopulation(size_t reserve_capacity) {
    v_.reserve(reserve_capacity);
    u_.reserve(reserve_capacity);
    I_syn_.reserve(reserve_capacity);
    I_ext_.reserve(reserve_capacity);
    I_base_.reserve(reserve_capacity);
    spiked_.reserve(reserve_capacity);

    C_trans_.reserve(reserve_capacity);
    C_glc_.reserve(reserve_capacity);
    metabolic_gate_.reserve(reserve_capacity);
    receptor_gain_.reserve(reserve_capacity);

    izh_params_.reserve(reserve_capacity);
    chem_params_.reserve(reserve_capacity);
    types_.reserve(reserve_capacity);
    positions_.reserve(reserve_capacity);
}

void NeuronPopulation::clear() noexcept {
    count_ = 0;
    v_.clear();
    u_.clear();
    I_syn_.clear();
    I_ext_.clear();
    I_base_.clear();
    spiked_.clear();

    C_trans_.clear();
    C_glc_.clear();
    metabolic_gate_.clear();
    receptor_gain_.clear();

    izh_params_.clear();
    chem_params_.clear();
    types_.clear();
    positions_.clear();
}

size_t NeuronPopulation::add_neuron(
    NeuronType type,
    const IzhikevichParams& izh,
    const LocalChemParams& chem,
    Vec3f pos
) {
    size_t idx = count_++;

    v_.push_back(izh.v_init);
    u_.push_back(izh.u_init);
    I_syn_.push_back(0.0f);
    I_ext_.push_back(0.0f);
    I_base_.push_back(type == NeuronType::Pacemaker ? 15.0f : 0.0f);
    spiked_.push_back(0);

    C_trans_.push_back(0.0f);
    C_glc_.push_back(chem.glc_max);
    metabolic_gate_.push_back(1.0f);
    receptor_gain_.push_back(1.0f);

    izh_params_.push_back(izh);
    chem_params_.push_back(chem);
    types_.push_back(type);
    positions_.push_back(pos);

    return idx;
}

void NeuronPopulation::remove_neuron(size_t dense_idx) {
    if (dense_idx >= count_) return;

    // Swap and pop with last element for O(1) removal
    size_t last = count_ - 1;
    if (dense_idx != last) {
        v_[dense_idx] = v_[last];
        u_[dense_idx] = u_[last];
        I_syn_[dense_idx] = I_syn_[last];
        I_ext_[dense_idx] = I_ext_[last];
        I_base_[dense_idx] = I_base_[last];
        spiked_[dense_idx] = spiked_[last];

        C_trans_[dense_idx] = C_trans_[last];
        C_glc_[dense_idx] = C_glc_[last];
        metabolic_gate_[dense_idx] = metabolic_gate_[last];
        receptor_gain_[dense_idx] = receptor_gain_[last];

        izh_params_[dense_idx] = izh_params_[last];
        chem_params_[dense_idx] = chem_params_[last];
        types_[dense_idx] = types_[last];
        positions_[dense_idx] = positions_[last];
    }

    v_.pop_back();
    u_.pop_back();
    I_syn_.pop_back();
    I_ext_.pop_back();
    I_base_.pop_back();
    spiked_.pop_back();

    C_trans_.pop_back();
    C_glc_.pop_back();
    metabolic_gate_.pop_back();
    receptor_gain_.pop_back();

    izh_params_.pop_back();
    chem_params_.pop_back();
    types_.pop_back();
    positions_.pop_back();

    count_--;
}

void NeuronPopulation::on_neuron_spiked(size_t dense_idx) {
    if (dense_idx >= count_) return;
    const auto& chem = chem_params_[dense_idx];

    // 1. Release quantal transmitter to local micro-domain
    C_trans_[dense_idx] += chem.q_release;

    // 2. Consume glucose for action potential repolarization
    float glc = C_glc_[dense_idx] - chem.glc_cost_per_spike;
    C_glc_[dense_idx] = std::max(0.0f, glc);
}

void NeuronPopulation::integrate_electrical(float dt) {
    // Exponential synaptic decay factor (tau_syn = 3.0 ms): exp(-dt / 3.0)
    const float syn_decay = std::exp(-dt / 3.0f);

    // Vectorized SIMD Hot Loop
    #pragma omp simd
    for (size_t i = 0; i < count_; ++i) {
        // Gated inputs by local metabolic health
        float gate = metabolic_gate_[i];
        float I_tot = (I_syn_[i] + I_ext_[i] + I_base_[i]) * gate;

        float v_curr = v_[i];
        float u_curr = u_[i];
        const auto& p = izh_params_[i];

        // Izhikevich numerical integration: dv/dt = 0.04v^2 + 5v + 140 - u + I
        float v_next = v_curr + dt * (0.04f * v_curr * v_curr + 5.0f * v_curr + 140.0f - u_curr + I_tot);
        float u_next = u_curr + dt * (p.a * (p.b * v_curr - u_curr));

        bool spike = (v_next >= 30.0f);
        spiked_[i] = spike ? 1 : 0;

        // Reset
        v_[i] = spike ? p.c : v_next;
        u_[i] = spike ? (u_next + p.d) : u_next;

        // Exponentially decay synaptic conductance and clear transient external stimulus
        I_syn_[i] *= syn_decay;
        I_ext_[i] = 0.0f;
    }
}

void NeuronPopulation::integrate_chemical(float dt_chem) {
    for (size_t i = 0; i < count_; ++i) {
        const auto& chem = chem_params_[i];

        // 1. Local transmitter reuptake / clearance: dC/dt = -C / tau
        float decay = std::exp(-dt_chem / std::max(0.1f, chem.tau_clearance_ms));
        C_trans_[i] *= decay;

        // 2. Receptor saturation / Hill kinetics gain:
        // Gain = 1 + (C^n / (Kd^n + C^n))
        float c = C_trans_[i];
        if (c > 0.001f) {
            float c_pow = std::pow(c, chem.hill_coeff);
            float kd_pow = std::pow(chem.kd_saturation, chem.hill_coeff);
            receptor_gain_[i] = 1.0f + (c_pow / (kd_pow + c_pow));
        } else {
            receptor_gain_[i] = 1.0f;
        }

        // 3. Glucose micro-channel replenishment
        float glc = C_glc_[i];
        glc += dt_chem * chem.glc_replenish_rate * (chem.glc_max - glc);
        glc = std::clamp(glc, 0.0f, chem.glc_max);
        C_glc_[i] = glc;

        // 4. Metabolic exhaustion gating (Smooth Sigmoid: 1.0 -> 0.0 when starving)
        constexpr float k_steepness = 30.0f;
        metabolic_gate_[i] = 1.0f / (1.0f + std::exp(-k_steepness * (glc - chem.glc_crit)));
    }
}

} // namespace neuro
