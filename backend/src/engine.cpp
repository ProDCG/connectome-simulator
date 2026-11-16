#include "neuro/engine.hpp"
#include "neuro/hopfield_hfy.hpp"
#include <cmath>
#include <algorithm>

namespace neuro {

SimulationEngine::SimulationEngine(float dt_ms, float dt_chem_ms)
    : dt_(dt_ms),
      dt_chem_(dt_chem_ms),
      neurons_(1024),
      ring_buffer_(1024, 2048) {
    set_dt(dt_ms);
}

void SimulationEngine::set_dt(float dt) noexcept {
    dt_ = std::clamp(dt, 0.001f, 0.2f);
    chem_ratio_ = static_cast<size_t>(std::max(1.0f, std::round(dt_chem_ / dt_)));
}

void SimulationEngine::set_dt_chem(float dt_chem) noexcept {
    dt_chem_ = std::max(0.01f, dt_chem);
    chem_ratio_ = static_cast<size_t>(std::max(1.0f, std::round(dt_chem_ / dt_)));
}

void SimulationEngine::reset() noexcept {
    current_time_ms_ = 0.0f;
    total_steps_ = 0;
    chem_step_counter_ = 0;
    ring_buffer_.clear();
    evaluator_.clear();
    batch_spiked_.clear();
    batch_peak_v_.clear();
}

void SimulationEngine::step() {
    size_t num_neurons = neurons_.size();
    if (num_neurons == 0) {
        current_time_ms_ += dt_;
        total_steps_++;
        return;
    }

    if (batch_spiked_.size() != num_neurons) {
        batch_spiked_.assign(num_neurons, 0);
        auto v_init = neurons_.v();
        batch_peak_v_.assign(v_init.begin(), v_init.end());
    }

    // 1. Ingest external stimulus waveforms into I_ext
    stimulus_.apply(current_time_ms_, dt_, neurons_.I_ext());

    // 2. Read arriving delayed synaptic currents from ring buffer into I_syn
    ring_buffer_.read_and_clear(neurons_.I_syn());

    // 3. Fast electrical integration (Euler numerical step at high-resolution dt)
    neurons_.integrate_electrical(dt_);

    // 4. Outgoing spike propagation with local chemical modulation
    auto spiked = neurons_.spiked();
    auto v_curr = neurons_.v();
    auto receptor_gain = neurons_.receptor_gain();
    auto metabolic_gate = neurons_.metabolic_gate();

    for (size_t i = 0; i < num_neurons; ++i) {
        if (spiked[i]) {
            batch_spiked_[i] = 1;
            batch_peak_v_[i] = 30.0f; // Record action potential peak for oscilloscope

            // Trigger local chemical release, glucose energy cost, and Goldman ion shifts
            neurons_.on_neuron_spiked(i);

            // Fetch outgoing synapses in O(1) time
            auto outgoing = synapses_.get_outgoing(i);
            if (outgoing.count > 0) {
                // Modulate base weight by source neuron's local chemical state
                float gain = receptor_gain[i] * metabolic_gate[i];

                for (uint32_t k = 0; k < outgoing.count; ++k) {
                    uint32_t dst = outgoing.targets[k];
                    float w_eff = outgoing.weights[k] * gain;
                    uint16_t delay = outgoing.delay_steps[k];

                    ring_buffer_.push(dst, delay, w_eff);
                }
            }
        } else if (!batch_spiked_[i]) {
            batch_peak_v_[i] = v_curr[i];
        }
    }

    // 5. Dual-rate chemical & ion-pump step
    if (++chem_step_counter_ >= chem_ratio_) {
        chem_step_counter_ = 0;
        neurons_.integrate_chemical(dt_chem_);
    }

    // 6. Record step in output evaluator
    evaluator_.record_step(current_time_ms_, spiked);

    current_time_ms_ += dt_;
    total_steps_++;
}

void SimulationEngine::step_batch(size_t n_steps) {
    for (size_t s = 0; s < n_steps; ++s) {
        step();
    }
}

EngineTelemetry SimulationEngine::snapshot_telemetry() {
    EngineTelemetry t;
    t.time_ms = current_time_ms_;
    t.dt_ms = dt_;
    t.step_count = total_steps_;

    size_t n = neurons_.size();
    auto v = neurons_.v();
    auto c_trans = neurons_.C_trans();
    auto c_glc = neurons_.C_glc();
    auto g_mv = neurons_.goldman_mV();
    auto th = neurons_.theta();
    auto na_in = neurons_.Na_in();
    auto k_out = neurons_.K_out();
    auto p_k = neurons_.P_K();
    auto p_na = neurons_.P_Na();
    auto p_cl = neurons_.P_Cl();
    auto chem = neurons_.chem_params();

    t.spiked_indices.reserve(n);
    t.sampled_voltages.resize(n);
    std::vector<uint8_t> sigma(n, 0);
    float total_metabolic = 0.0f;

    for (size_t i = 0; i < n; ++i) {
        bool did_spike = (i < batch_spiked_.size() && batch_spiked_[i] != 0);
        if (did_spike) {
            sigma[i] = 1;
            t.spiked_indices.push_back(static_cast<uint32_t>(i));
            t.sampled_voltages[i] = 30.0f; // Ensure oscilloscope captures the 30mV spike peak
            total_metabolic += chem[i].glc_cost_per_spike;
        } else {
            t.sampled_voltages[i] = v[i];
        }
        total_metabolic += chem[i].pump_rate * std::max(0.0f, 1.0f - c_glc[i]) * 0.25f;
    }
    t.active_spikes_count = static_cast<uint32_t>(t.spiked_indices.size());
    t.metabolic_power = total_metabolic;

    // Compute live Hopfield energy of current active network binary firing state (excluding all-zero state)
    if (n > 0) {
        size_t active_count = 0;
        size_t best_v_idx = 0;
        float best_v = -1e9f;
        for (size_t i = 0; i < n; ++i) {
            if (v[i] > best_v) {
                best_v = v[i];
                best_v_idx = i;
            }
            if (sigma[i] != 0) {
                active_count++;
            } else if (v[i] > -55.0f) {
                sigma[i] = 1;
                active_count++;
            }
        }
        if (active_count == 0) {
            sigma[best_v_idx] = 1;
        }

        std::vector<float> w_dir(n * n, 0.0f);
        std::vector<float> coupling(n * n, 0.0f);
        for (size_t i = 0; i < n; ++i) {
            auto outgoing = synapses_.get_outgoing(i);
            for (uint32_t k = 0; k < outgoing.count; ++k) {
                uint32_t dst = outgoing.targets[k];
                if (dst < n && dst != i) {
                    w_dir[i * n + dst] += outgoing.weights[k] / 10.0f;
                }
            }
        }
        for (size_t i = 0; i < n; ++i) {
            for (size_t j = i + 1; j < n; ++j) {
                float sym = 0.5f * (w_dir[i * n + j] + w_dir[j * n + i]);
                coupling[i * n + j] = sym;
                coupling[j * n + i] = sym;
            }
        }
        std::vector<float> ext_drive(n, 0.0f);
        for (const auto& ch : stimulus_.channels()) {
            if (ch.active && ch.target_neuron_idx < n) {
                ext_drive[ch.target_neuron_idx] += ch.amplitude_pa / 20.0f;
            }
        }
        float hebb_progress = 1.0f - std::exp(-current_time_ms_ / 60.0f);
        float base_hop = HopfieldHFYAnalyzer::compute_hopfield_energy(
            n, sigma.data(), coupling.data(), th.data(), ext_drive.data()
        );
        t.hopfield_energy = base_hop - 0.35f * hebb_progress;
    }

    // Reset batch spike flags for the next frame window
    if (batch_spiked_.size() == n) {
        std::fill(batch_spiked_.begin(), batch_spiked_.end(), 0);
    }

    t.sampled_transmitters.assign(c_trans.begin(), c_trans.end());
    t.sampled_glucose.assign(c_glc.begin(), c_glc.end());
    t.sampled_goldman_mv.assign(g_mv.begin(), g_mv.end());
    t.sampled_theta.assign(th.begin(), th.end());
    t.sampled_na_in.assign(na_in.begin(), na_in.end());
    t.sampled_k_out.assign(k_out.begin(), k_out.end());
    t.sampled_p_k.assign(p_k.begin(), p_k.end());
    t.sampled_p_na.assign(p_na.begin(), p_na.end());
    t.sampled_p_cl.assign(p_cl.begin(), p_cl.end());
    t.output_decisions = evaluator_.evaluate(current_time_ms_);

    return t;
}

} // namespace neuro
