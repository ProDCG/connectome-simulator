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

    K_in_.reserve(reserve_capacity);
    K_out_.reserve(reserve_capacity);
    Na_in_.reserve(reserve_capacity);
    Na_out_.reserve(reserve_capacity);
    Cl_in_.reserve(reserve_capacity);
    Cl_out_.reserve(reserve_capacity);
    P_K_.reserve(reserve_capacity);
    P_Na_.reserve(reserve_capacity);
    P_Cl_.reserve(reserve_capacity);
    goldman_mV_.reserve(reserve_capacity);
    theta_.reserve(reserve_capacity);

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

    K_in_.clear();
    K_out_.clear();
    Na_in_.clear();
    Na_out_.clear();
    Cl_in_.clear();
    Cl_out_.clear();
    P_K_.clear();
    P_Na_.clear();
    P_Cl_.clear();
    goldman_mV_.clear();
    theta_.clear();

    izh_params_.clear();
    chem_params_.clear();
    types_.clear();
    positions_.clear();
}

float NeuronPopulation::compute_goldman_mV(
    float p_k, float p_na, float p_cl,
    float k_in, float k_out,
    float na_in, float na_out,
    float cl_in, float cl_out
) noexcept {
    float num = std::max(1e-4f, p_k * k_out + p_na * na_out + p_cl * cl_in);
    float den = std::max(1e-4f, p_k * k_in  + p_na * na_in  + p_cl * cl_out);
    return 27.0f * std::log(num / den);
}

float NeuronPopulation::compute_hopfield_theta(
    float goldman_mv,
    float glc_saturation
) noexcept {
    constexpr float V_CRIT_MV = -50.0f;
    float glc = std::clamp(glc_saturation, 0.0f, 1.5f);
    float deficit = std::max(0.0f, 1.0f - glc);
    float base_theta = std::max(0.35f, (V_CRIT_MV - goldman_mv) / 15.0f);
    float metabolic_factor = 1.0f + 0.65f * deficit;
    float atp_barrier = 1.30f * deficit * deficit;
    return base_theta * metabolic_factor + atp_barrier;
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
    float init_glc = std::clamp(chem.glc_max, 0.0f, 1.5f);
    C_glc_.push_back(init_glc);
    float init_gate = 1.0f / (1.0f + std::exp(-30.0f * (init_glc - chem.glc_crit)));
    metabolic_gate_.push_back(init_gate);
    receptor_gain_.push_back(1.0f);

    K_in_.push_back(chem.k_in_init);
    K_out_.push_back(chem.k_out_init);
    Na_in_.push_back(chem.na_in_init);
    Na_out_.push_back(chem.na_out_init);
    Cl_in_.push_back(chem.cl_in_init);
    Cl_out_.push_back(chem.cl_out_init);
    P_K_.push_back(chem.p_k_base);
    P_Na_.push_back(chem.p_na_base);
    P_Cl_.push_back(chem.p_cl_base);

    float g_mv = compute_goldman_mV(
        chem.p_k_base, chem.p_na_base, chem.p_cl_base,
        chem.k_in_init, chem.k_out_init,
        chem.na_in_init, chem.na_out_init,
        chem.cl_in_init, chem.cl_out_init
    );
    goldman_mV_.push_back(g_mv);
    theta_.push_back(compute_hopfield_theta(g_mv, init_glc));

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

        K_in_[dense_idx] = K_in_[last];
        K_out_[dense_idx] = K_out_[last];
        Na_in_[dense_idx] = Na_in_[last];
        Na_out_[dense_idx] = Na_out_[last];
        Cl_in_[dense_idx] = Cl_in_[last];
        Cl_out_[dense_idx] = Cl_out_[last];
        P_K_[dense_idx] = P_K_[last];
        P_Na_[dense_idx] = P_Na_[last];
        P_Cl_[dense_idx] = P_Cl_[last];
        goldman_mV_[dense_idx] = goldman_mV_[last];
        theta_[dense_idx] = theta_[last];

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

    K_in_.pop_back();
    K_out_.pop_back();
    Na_in_.pop_back();
    Na_out_.pop_back();
    Cl_in_.pop_back();
    Cl_out_.pop_back();
    P_K_.pop_back();
    P_Na_.pop_back();
    P_Cl_.pop_back();
    goldman_mV_.pop_back();
    theta_.pop_back();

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

    // 3. Ion gradient shifts across membrane upon action potential firing:
    //    Na+ enters cell, K+ exits cell, Cl- accumulates slightly
    Na_in_[dense_idx] += chem.delta_na_spike;
    Na_out_[dense_idx] = std::max(5.0f, Na_out_[dense_idx] - chem.delta_na_spike);
    K_out_[dense_idx] += chem.delta_k_spike;
    K_in_[dense_idx] = std::max(5.0f, K_in_[dense_idx] - chem.delta_k_spike);
    Cl_in_[dense_idx] += chem.delta_cl_spike;

    // 4. Post-spike permeability changes (afterhyperpolarization & Na+ inactivation):
    //    K+ conductance rises to repolarize, Cl- permeability dips, Na+ inactivates
    P_K_[dense_idx] = std::min(3.0f, P_K_[dense_idx] + 0.35f);
    P_Cl_[dense_idx] = std::max(0.01f, P_Cl_[dense_idx] * 0.80f);
    P_Na_[dense_idx] = std::max(0.01f, chem.p_na_base * 0.60f);

    // 5. Recompute Goldman resting/threshold potential and Hopfield threshold theta_i
    float g_mv = compute_goldman_mV(
        P_K_[dense_idx], P_Na_[dense_idx], P_Cl_[dense_idx],
        K_in_[dense_idx], K_out_[dense_idx],
        Na_in_[dense_idx], Na_out_[dense_idx],
        Cl_in_[dense_idx], Cl_out_[dense_idx]
    );
    goldman_mV_[dense_idx] = g_mv;
    theta_[dense_idx] = compute_hopfield_theta(g_mv, C_glc_[dense_idx]);
}

void NeuronPopulation::integrate_electrical(float dt) {
    // Exponential synaptic decay factor (tau_syn = 6.0 ms): exp(-dt / 6.0)
    const float syn_decay = std::exp(-dt / 6.0f);
    constexpr float BASELINE_GOLDMAN_MV = -69.2775f;
    const float na_alpha = std::min(1.0f, dt / 12.0f);

    // Vectorized SIMD Hot Loop
    #pragma omp simd
    for (size_t i = 0; i < count_; ++i) {
        const auto& chem = chem_params_[i];
        float gate = metabolic_gate_[i];
        float I_drive_raw = I_syn_[i] + I_ext_[i] + I_base_[i];
        float I_drive = std::max(0.0f, I_drive_raw) * gate;

        // Electrical stimulation & synaptic drive open voltage-gated Na+ channels
        float target_p_na = chem.p_na_base + 0.0012f * std::min(I_drive, 60.0f);
        P_Na_[i] += na_alpha * (target_p_na - P_Na_[i]);

        // Update live Goldman resting/threshold potential and Hopfield theta_i
        float g_mv = compute_goldman_mV(
            P_K_[i], P_Na_[i], P_Cl_[i],
            K_in_[i], K_out_[i],
            Na_in_[i], Na_out_[i],
            Cl_in_[i], Cl_out_[i]
        );
        goldman_mV_[i] = g_mv;
        theta_[i] = compute_hopfield_theta(g_mv, C_glc_[i]);

        // Shift effective excitability bias according to Goldman potential departure
        float goldman_bias = 0.25f * (g_mv - BASELINE_GOLDMAN_MV);
        float I_tot = (I_drive_raw * gate) + goldman_bias;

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
    const float perm_alpha = 1.0f - std::exp(-dt_chem / 4.0f);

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
        glc = std::clamp(glc, 0.0f, std::max(0.01f, chem.glc_max));
        C_glc_[i] = glc;

        // 4. Metabolic exhaustion gating (Smooth Sigmoid: 1.0 -> 0.0 when starving)
        constexpr float k_steepness = 30.0f;
        float gate = 1.0f / (1.0f + std::exp(-k_steepness * (glc - chem.glc_crit)));
        metabolic_gate_[i] = gate;

        // 5. Na+/K+-ATPase active ion pump recovery driven by nutrient saturation & metabolic gate
        float pump_alpha = std::min(1.0f, dt_chem * chem.pump_rate * glc * gate);
        Na_in_[i]  += pump_alpha * (chem.na_in_init  - Na_in_[i]);
        Na_out_[i] += pump_alpha * (chem.na_out_init - Na_out_[i]);
        K_in_[i]   += pump_alpha * (chem.k_in_init   - K_in_[i]);
        K_out_[i]  += pump_alpha * (chem.k_out_init  - K_out_[i]);
        Cl_in_[i]  += pump_alpha * (chem.cl_in_init  - Cl_in_[i]);
        Cl_out_[i] += pump_alpha * (chem.cl_out_init - Cl_out_[i]);

        // 6. Membrane permeability relaxation toward baseline values
        P_K_[i]  += perm_alpha * (chem.p_k_base  - P_K_[i]);
        P_Na_[i] += perm_alpha * (chem.p_na_base - P_Na_[i]);
        P_Cl_[i] += perm_alpha * (chem.p_cl_base - P_Cl_[i]);

        // 7. Recompute Goldman potential and dynamic Hopfield threshold theta_i
        float g_mv = compute_goldman_mV(
            P_K_[i], P_Na_[i], P_Cl_[i],
            K_in_[i], K_out_[i],
            Na_in_[i], Na_out_[i],
            Cl_in_[i], Cl_out_[i]
        );
        goldman_mV_[i] = g_mv;
        theta_[i] = compute_hopfield_theta(g_mv, glc);
    }
}

} // namespace neuro
