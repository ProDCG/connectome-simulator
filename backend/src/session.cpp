#include "neuro/session.hpp"
#include "neuro/hopfield_hfy.hpp"
#include <algorithm>

namespace neuro {

Session::Session(float dt_ms, float dt_chem_ms)
    : engine_(dt_ms, dt_chem_ms) {}

void Session::push_command(SessionCommand cmd) {
    std::lock_guard<std::mutex> lock(mutex_);
    command_queue_.push_back(std::move(cmd));
}

std::vector<NodeDescriptor> Session::get_nodes() const {
    const_cast<Session*>(this)->flush_commands();
    std::lock_guard<std::mutex> lock(mutex_);
    return nodes_;
}

std::vector<EdgeDescriptor> Session::get_edges() const {
    const_cast<Session*>(this)->flush_commands();
    std::lock_guard<std::mutex> lock(mutex_);
    return edges_;
}

void Session::flush_commands() {
    std::vector<SessionCommand> local_queue;
    {
        std::lock_guard<std::mutex> lock(mutex_);
        if (command_queue_.empty()) return;
        local_queue.swap(command_queue_);
    }

    bool topology_changed = false;

    for (const auto& cmd : local_queue) {
        std::visit([&](auto&& c) {
            using T = std::decay_t<decltype(c)>;
            if constexpr (std::is_same_v<T, CmdPlaceNeuron>) {
                // Remove existing if duplicate ID
                std::erase_if(nodes_, [&](const auto& n) { return n.id == c.node.id; });
                nodes_.push_back(c.node);
                topology_changed = true;
            }
            else if constexpr (std::is_same_v<T, CmdRemoveNeuron>) {
                std::erase_if(nodes_, [&](const auto& n) { return n.id == c.id; });
                // Also remove all edges connected to this neuron
                std::erase_if(edges_, [&](const auto& e) {
                    return e.source_id == c.id || e.target_id == c.id;
                });
                engine_.stimulus().remove_channel(c.id);
                engine_.evaluator().remove_channel(c.id);
                topology_changed = true;
            }
            else if constexpr (std::is_same_v<T, CmdUpdateNeuron>) {
                for (auto& n : nodes_) {
                    if (n.id == c.id) {
                        n.izh = c.izh;
                        n.chem = c.chem;
                        n.type = c.type;
                        break;
                    }
                }
                topology_changed = true;
            }
            else if constexpr (std::is_same_v<T, CmdConnectEdge>) {
                std::erase_if(edges_, [&](const auto& e) { return e.id == c.edge.id; });
                edges_.push_back(c.edge);
                topology_changed = true;
            }
            else if constexpr (std::is_same_v<T, CmdDisconnectEdge>) {
                std::erase_if(edges_, [&](const auto& e) { return e.id == c.id; });
                topology_changed = true;
            }
            else if constexpr (std::is_same_v<T, CmdUpdateEdge>) {
                for (auto& e : edges_) {
                    if (e.id == c.id) {
                        e.weight = c.weight;
                        if (c.diameter_um > 0.0f) e.diameter_um = c.diameter_um;
                        if (c.delay_ms > 0.0f) e.delay_ms = c.delay_ms;
                        break;
                    }
                }
                topology_changed = true;
            }
            else if constexpr (std::is_same_v<T, CmdSetTimestep>) {
                engine_.set_dt(c.dt_ms);
                topology_changed = true;
            }
            else if constexpr (std::is_same_v<T, CmdSetStimulus>) {
                user_stimuli_[c.target_neuron_id] = c;
                auto it = user_to_dense_node_.find(c.target_neuron_id);
                if (it != user_to_dense_node_.end()) {
                    engine_.stimulus().set_channel({
                        it->second,
                        c.waveform,
                        c.amplitude_pa,
                        c.frequency_hz,
                        c.duty_cycle,
                        c.phase_deg,
                        c.active
                    });
                }
            }
            else if constexpr (std::is_same_v<T, CmdSetOutputRule>) {
                user_outputs_[c.target_neuron_id] = c;
                auto it = user_to_dense_node_.find(c.target_neuron_id);
                if (it != user_to_dense_node_.end()) {
                    engine_.evaluator().set_channel({
                        it->second,
                        c.mode,
                        c.window_ms,
                        c.threshold
                    });
                }
            }
            else if constexpr (std::is_same_v<T, CmdSimControl>) {
                if (c.action == CmdSimControl::Action::Play) {
                    is_playing_.store(true);
                    speed_multiplier_.store(c.speed_multiplier);
                } else if (c.action == CmdSimControl::Action::Pause) {
                    is_playing_.store(false);
                } else if (c.action == CmdSimControl::Action::Step) {
                    is_playing_.store(false);
                    engine_.step_batch(c.step_count);
                } else if (c.action == CmdSimControl::Action::Reset) {
                    engine_.reset();
                    // Re-apply output evaluator rules after reset
                    for (const auto& [uid, o] : user_outputs_) {
                        auto it = user_to_dense_node_.find(uid);
                        if (it != user_to_dense_node_.end()) {
                            engine_.evaluator().set_channel({
                                it->second,
                                o.mode,
                                o.window_ms,
                                o.threshold
                            });
                        }
                    }
                } else if (c.action == CmdSimControl::Action::ClearAll) {
                    nodes_.clear();
                    edges_.clear();
                    user_stimuli_.clear();
                    user_outputs_.clear();
                    engine_.reset();
                    topology_changed = true;
                }
            }
        }, cmd);
    }

    if (topology_changed) {
        rebuild_circuit();
    }
}

void Session::rebuild_circuit() {
    user_to_dense_node_.clear();
    dense_to_user_node_.clear();
    engine_.neurons().clear();
    engine_.synapses().clear();
    engine_.ring_buffer().clear();
    engine_.stimulus().clear();
    engine_.evaluator().clear();

    // 1. Rebuild neurons
    for (size_t i = 0; i < nodes_.size(); ++i) {
        const auto& n = nodes_[i];
        size_t dense_idx = engine_.neurons().add_neuron(n.type, n.izh, n.chem, n.position);
        user_to_dense_node_[n.id] = dense_idx;
        dense_to_user_node_[dense_idx] = n.id;
    }

    // 2. Rebuild synapses with biophysical distance, cable velocity delay, and attenuation
    size_t max_delay_steps_needed = 400;
    for (auto& e : edges_) {
        auto src_it = user_to_dense_node_.find(e.source_id);
        auto dst_it = user_to_dense_node_.find(e.target_id);
        if (src_it != user_to_dense_node_.end() && dst_it != user_to_dense_node_.end()) {
            const auto& src_node = nodes_[src_it->second];
            const auto& dst_node = nodes_[dst_it->second];

            // Compute 3D Euclidean axon length in micrometers
            e.distance_um = biophysics::calculate_axon_distance_um(src_node.position, dst_node.position);
            if (e.diameter_um < biophysics::MIN_AXON_DIAMETER_UM) {
                e.diameter_um = biophysics::DEFAULT_DIAMETER_MEAN_UM;
            }

            // Compute biophysical travel delay: t = L / (0.6 * sqrt(d)) if not explicitly set
            if (e.delay_ms <= 0.0f) {
                e.delay_ms = biophysics::calculate_axon_delay_ms(e.distance_um, e.diameter_um);
            }

            // Compute spatial electrotonic cable attenuation: exp(-L / lambda(d))
            float atten = biophysics::calculate_cable_attenuation(e.distance_um, e.diameter_um);
            float sign = (src_node.type == NeuronType::Inhibitory) ? -1.0f : 1.0f;
            float effective_base_weight = sign * std::abs(e.weight) * atten;

            size_t delay_steps = static_cast<size_t>(std::ceil(e.delay_ms / engine_.dt())) + 16;
            max_delay_steps_needed = std::max(max_delay_steps_needed, delay_steps);

            engine_.synapses().add_synapse(
                static_cast<uint32_t>(src_it->second),
                static_cast<uint32_t>(dst_it->second),
                effective_base_weight,
                e.delay_ms,
                engine_.dt()
            );
        }
    }

    // 3. Re-bind stimuli and output rules to updated dense indices
    for (const auto& [uid, s] : user_stimuli_) {
        auto it = user_to_dense_node_.find(uid);
        if (it != user_to_dense_node_.end()) {
            engine_.stimulus().set_channel({
                it->second,
                s.waveform,
                s.amplitude_pa,
                s.frequency_hz,
                s.duty_cycle,
                s.phase_deg,
                s.active
            });
        }
    }

    for (const auto& [uid, o] : user_outputs_) {
        auto it = user_to_dense_node_.find(uid);
        if (it != user_to_dense_node_.end()) {
            engine_.evaluator().set_channel({
                it->second,
                o.mode,
                o.window_ms,
                o.threshold
            });
        }
    }

    engine_.synapses().rebuild_index(engine_.neurons().size());
    engine_.ring_buffer().resize(
        std::max<size_t>(1024, engine_.neurons().size() + 64),
        std::max<size_t>(2048, max_delay_steps_needed)
    );
}

EngineTelemetry Session::step_frame(size_t default_steps_per_frame) {
    flush_commands();

    if (is_playing_.load()) {
        float speed = std::max(0.1f, speed_multiplier_.load());
        size_t steps_to_run = static_cast<size_t>(std::round(default_steps_per_frame * speed));
        engine_.step_batch(steps_to_run);
    }

    auto raw_telemetry = engine_.snapshot_telemetry();

    // Translate dense indices to user node IDs for the telemetry payload
    EngineTelemetry user_telemetry;
    user_telemetry.time_ms = raw_telemetry.time_ms;
    user_telemetry.step_count = raw_telemetry.step_count;
    user_telemetry.active_spikes_count = raw_telemetry.active_spikes_count;

    user_telemetry.spiked_indices.reserve(raw_telemetry.spiked_indices.size());
    for (uint32_t dense_idx : raw_telemetry.spiked_indices) {
        auto it = dense_to_user_node_.find(dense_idx);
        if (it != dense_to_user_node_.end()) {
            user_telemetry.spiked_indices.push_back(it->second);
        }
    }

    user_telemetry.sampled_voltages = std::move(raw_telemetry.sampled_voltages);
    user_telemetry.sampled_transmitters = std::move(raw_telemetry.sampled_transmitters);
    user_telemetry.sampled_glucose = std::move(raw_telemetry.sampled_glucose);
    user_telemetry.sampled_goldman_mv = std::move(raw_telemetry.sampled_goldman_mv);
    user_telemetry.sampled_theta = std::move(raw_telemetry.sampled_theta);
    user_telemetry.sampled_na_in = std::move(raw_telemetry.sampled_na_in);
    user_telemetry.sampled_k_out = std::move(raw_telemetry.sampled_k_out);
    user_telemetry.sampled_p_k = std::move(raw_telemetry.sampled_p_k);
    user_telemetry.sampled_p_na = std::move(raw_telemetry.sampled_p_na);
    user_telemetry.sampled_p_cl = std::move(raw_telemetry.sampled_p_cl);
    user_telemetry.hopfield_energy = raw_telemetry.hopfield_energy;
    user_telemetry.metabolic_power = raw_telemetry.metabolic_power;

    user_telemetry.output_decisions.reserve(raw_telemetry.output_decisions.size());
    for (auto dec : raw_telemetry.output_decisions) {
        auto it = dense_to_user_node_.find(dec.target_neuron_idx);
        if (it != dense_to_user_node_.end()) {
            dec.target_neuron_idx = it->second;
            user_telemetry.output_decisions.push_back(dec);
        }
    }

    return user_telemetry;
}

HopfieldResult Session::run_hopfield_analysis(const HopfieldConfig& config) {
    flush_commands();

    std::vector<NodeDescriptor> nodes_copy;
    std::vector<EdgeDescriptor> edges_copy;
    std::vector<StimulusChannel> stimuli_copy;
    float dt = 0.05f;
    float dt_chem = 0.5f;

    {
        std::lock_guard<std::mutex> lock(mutex_);
        nodes_copy = nodes_;
        edges_copy = edges_;
        stimuli_copy = engine_.stimulus().channels();
        dt = engine_.dt();
        dt_chem = engine_.dt_chem();
    }

    auto result = HopfieldHFYAnalyzer::run(nodes_copy, edges_copy, stimuli_copy, config, dt, dt_chem);
    if (config.apply_optimized_weights && !result.edge_stats.empty()) {
        for (const auto& es : result.edge_stats) {
            push_command(CmdUpdateEdge{es.edge_id, es.recommended_weight, -1.0f, -1.0f});
        }
    }
    return result;
}

} // namespace neuro
