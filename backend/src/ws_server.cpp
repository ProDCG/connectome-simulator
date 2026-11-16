#include "neuro/ws_server.hpp"
#include "neuro/schema.hpp"
#include "neuro/hopfield_hfy.hpp"
#include <ixwebsocket/IXWebSocketServer.h>
#include <ixwebsocket/IXWebSocket.h>
#include <nlohmann/json.hpp>
#include <iostream>
#include <chrono>

namespace neuro {

using json = nlohmann::json;

struct SimWebSocketServer::Impl {
    ix::WebSocketServer server;

    Impl(int port) : server(port, "0.0.0.0") {}

    void broadcast(const std::string& msg) {
        for (auto& client : server.getClients()) {
            if (client->getReadyState() == ix::ReadyState::Open) {
                client->sendText(msg);
            }
        }
    }
};

SimWebSocketServer::SimWebSocketServer(Session& session, int port)
    : session_(session), port_(port), pimpl_(std::make_unique<Impl>(port)) {}

SimWebSocketServer::~SimWebSocketServer() {
    stop();
}

bool SimWebSocketServer::start() {
    if (running_.load()) return true;

    pimpl_->server.setOnClientMessageCallback(
        [this](std::shared_ptr<ix::ConnectionState> connectionState,
               ix::WebSocket& webSocket,
               const std::unique_ptr<ix::WebSocketMessage>& msg) {
            (void)connectionState;
            (void)webSocket;
            if (msg->type == ix::WebSocketMessageType::Open) {
                std::cout << "[WS] Client connected from " << msg->openInfo.uri << std::endl;
            } else if (msg->type == ix::WebSocketMessageType::Close) {
                std::cout << "[WS] Client disconnected." << std::endl;
            } else if (msg->type == ix::WebSocketMessageType::Message) {
                handle_client_message(msg->str);
            }
        }
    );

    auto res = pimpl_->server.listen();
    if (!res.first) {
        std::cerr << "[WS Server] Listen failed: " << res.second << std::endl;
        return false;
    }

    pimpl_->server.start();
    running_.store(true);

    broadcast_thread_ = std::thread(&SimWebSocketServer::run_broadcast_loop, this);
    std::cout << "[WS Server] Running on ws://0.0.0.0:" << port_ << std::endl;
    return true;
}

void SimWebSocketServer::stop() {
    if (!running_.load()) return;
    running_.store(false);

    if (broadcast_thread_.joinable()) {
        broadcast_thread_.join();
    }

    pimpl_->server.stop();
}

void SimWebSocketServer::run_broadcast_loop() {
    using namespace std::chrono_literals;

    while (running_.load()) {
        auto frame_start = std::chrono::steady_clock::now();

        // 1. Step simulation session (e.g. 1000 steps of 0.01ms = 10ms biophysical time per frame)
        size_t steps_per_frame = static_cast<size_t>(std::max(1.0f, std::round(10.0f / session_.dt_ms())));
        auto telemetry = session_.step_frame(steps_per_frame);

        // 2. Format telemetry payload
        json tj;
        tj["type"] = "TELEMETRY";
        tj["time_ms"] = telemetry.time_ms;
        tj["step_count"] = telemetry.step_count;
        tj["dt_ms"] = session_.dt_ms();
        tj["active_spikes_count"] = telemetry.active_spikes_count;
        tj["spiked_indices"] = telemetry.spiked_indices;
        tj["voltages"] = telemetry.sampled_voltages;
        tj["transmitters"] = telemetry.sampled_transmitters;
        tj["glucose"] = telemetry.sampled_glucose;
        tj["goldman_mv"] = telemetry.sampled_goldman_mv;
        tj["theta"] = telemetry.sampled_theta;
        tj["na_in"] = telemetry.sampled_na_in;
        tj["k_out"] = telemetry.sampled_k_out;
        tj["p_k"] = telemetry.sampled_p_k;
        tj["p_na"] = telemetry.sampled_p_na;
        tj["p_cl"] = telemetry.sampled_p_cl;
        tj["hopfield_energy"] = telemetry.hopfield_energy;
        tj["metabolic_power"] = telemetry.metabolic_power;

        json out_arr = json::array();
        for (const auto& dec : telemetry.output_decisions) {
            out_arr.push_back({
                {"target_neuron_id", dec.target_neuron_idx},
                {"raw_value", dec.raw_value},
                {"firing_rate_hz", dec.firing_rate_hz},
                {"boolean_decision", dec.boolean_decision},
                {"total_spikes", dec.total_spikes}
            });
        }
        tj["output_decisions"] = out_arr;

        // Broadcast to all connected clients
        pimpl_->broadcast(tj.dump());

        // 60 FPS pacing (~16.6ms frame duration)
        auto elapsed = std::chrono::steady_clock::now() - frame_start;
        auto sleep_dur = 16ms - elapsed;
        if (sleep_dur > 0ms) {
            std::this_thread::sleep_for(sleep_dur);
        }
    }
}

static StimulusWaveform str_to_waveform(const std::string& s) {
    if (s == "DCCurrent") return StimulusWaveform::DCCurrent;
    if (s == "PulseTrain") return StimulusWaveform::PulseTrain;
    if (s == "PoissonSpikes") return StimulusWaveform::PoissonSpikes;
    if (s == "SineWave") return StimulusWaveform::SineWave;
    return StimulusWaveform::None;
}

static OutputDecodeMode str_to_decode_mode(const std::string& s) {
    if (s == "FiringRateHz") return OutputDecodeMode::FiringRateHz;
    if (s == "FirstSpikeLatency") return OutputDecodeMode::FirstSpikeLatency;
    return OutputDecodeMode::SpikeCount;
}

static NeuronType str_to_neuron_type(const std::string& s) {
    if (s == "Inhibitory") return NeuronType::Inhibitory;
    if (s == "Pacemaker") return NeuronType::Pacemaker;
    return NeuronType::Excitatory;
}

static LocalChemParams parse_chem_params(const json& jc) {
    LocalChemParams chem;
    chem.tau_clearance_ms = jc.value("tau_clearance_ms", 3.0f);
    chem.q_release = jc.value("q_release", 1.0f);
    chem.kd_saturation = jc.value("kd_saturation", 2.0f);
    chem.hill_coeff = jc.value("hill_coeff", 2.0f);
    chem.glc_max = jc.value("glc_max", 1.0f);
    chem.glc_replenish_rate = jc.value("glc_replenish_rate", 0.05f);
    chem.glc_cost_per_spike = jc.value("glc_cost_per_spike", 0.06f);
    chem.glc_crit = jc.value("glc_crit", 0.15f);
    chem.k_in_init = jc.value("k_in_init", 140.0f);
    chem.k_out_init = jc.value("k_out_init", 4.0f);
    chem.na_in_init = jc.value("na_in_init", 12.0f);
    chem.na_out_init = jc.value("na_out_init", 145.0f);
    chem.cl_in_init = jc.value("cl_in_init", 4.0f);
    chem.cl_out_init = jc.value("cl_out_init", 110.0f);
    chem.p_k_base = jc.value("p_k_base", 1.00f);
    chem.p_na_base = jc.value("p_na_base", 0.05f);
    chem.p_cl_base = jc.value("p_cl_base", 0.10f);
    chem.delta_na_spike = jc.value("delta_na_spike", 1.2f);
    chem.delta_k_spike = jc.value("delta_k_spike", 1.2f);
    chem.delta_cl_spike = jc.value("delta_cl_spike", 0.2f);
    chem.pump_rate = jc.value("pump_rate", 0.08f);
    return chem;
}

void SimWebSocketServer::handle_client_message(const std::string& msg_str) {
    try {
        json j = json::parse(msg_str);
        std::string type = j.value("type", "");

        if (type == "PLACE_NEURON") {
            const auto& jn = j["node"];
            NodeDescriptor n;
            n.id = jn.value("id", 0);
            n.type = str_to_neuron_type(jn.value("type", "Excitatory"));

            if (jn.contains("position") && jn["position"].is_array() && jn["position"].size() >= 3) {
                n.position.x = jn["position"][0].get<float>();
                n.position.y = jn["position"][1].get<float>();
                n.position.z = jn["position"][2].get<float>();
            }

            if (jn.contains("izhikevich")) {
                const auto& ji = jn["izhikevich"];
                n.izh.a = ji.value("a", 0.02f);
                n.izh.b = ji.value("b", 0.20f);
                n.izh.c = ji.value("c", -65.0f);
                n.izh.d = ji.value("d", 8.0f);
                n.izh.v_init = ji.value("v_init", -65.0f);
                n.izh.u_init = ji.value("u_init", -13.0f);
            }

            if (jn.contains("chemical")) {
                n.chem = parse_chem_params(jn["chemical"]);
            }

            session_.push_command(CmdPlaceNeuron{n});
        }
        else if (type == "REMOVE_NEURON") {
            uint32_t id = j.value("id", 0);
            session_.push_command(CmdRemoveNeuron{id});
        }
        else if (type == "UPDATE_NEURON") {
            uint32_t id = j.value("id", 0);
            IzhikevichParams izh;
            LocalChemParams chem;
            std::string nt_str = j.value("neuron_type", j.value("type", "Excitatory"));
            NeuronType ntype = str_to_neuron_type(nt_str);

            if (j.contains("izhikevich")) {
                const auto& ji = j["izhikevich"];
                izh.a = ji.value("a", 0.02f);
                izh.b = ji.value("b", 0.20f);
                izh.c = ji.value("c", -65.0f);
                izh.d = ji.value("d", 8.0f);
            }
            if (j.contains("chemical")) {
                chem = parse_chem_params(j["chemical"]);
            }
            session_.push_command(CmdUpdateNeuron{id, izh, chem, ntype});
        }
        else if (type == "CONNECT_EDGE") {
            const auto& je = j["edge"];
            EdgeDescriptor e;
            e.id = je.value("id", 0);
            e.source_id = je.value("source", 0);
            e.target_id = je.value("target", 0);
            e.weight = je.value("weight", 1.0f);
            e.delay_ms = je.value("delay_ms", 1.0f);
            e.diameter_um = je.value("diameter_um", 0.60f);
            session_.push_command(CmdConnectEdge{e});
        }
        else if (type == "DISCONNECT_EDGE") {
            uint32_t id = j.value("id", 0);
            session_.push_command(CmdDisconnectEdge{id});
        }
        else if (type == "UPDATE_EDGE") {
            uint32_t id = j.value("id", 0);
            float weight = j.value("weight", 1.0f);
            float delay_ms = j.value("delay_ms", 1.0f);
            float diameter_um = j.value("diameter_um", 0.60f);
            session_.push_command(CmdUpdateEdge{id, weight, delay_ms, diameter_um});
        }
        else if (type == "SET_TIMESTEP") {
            float dt_ms = j.value("dt_ms", 0.01f);
            session_.push_command(CmdSetTimestep{dt_ms});
        }
        else if (type == "SET_STIMULUS") {
            CmdSetStimulus s;
            s.target_neuron_id = j.value("target_neuron_id", 0);
            s.waveform = str_to_waveform(j.value("waveform", "None"));
            s.amplitude_pa = j.value("amplitude_pa", 15.0f);
            s.frequency_hz = j.value("frequency_hz", 50.0f);
            s.duty_cycle = j.value("duty_cycle", 0.5f);
            s.phase_deg = j.value("phase_deg", 0.0f);
            s.active = j.value("active", true);
            session_.push_command(s);
        }
        else if (type == "SET_OUTPUT_RULE") {
            CmdSetOutputRule o;
            o.target_neuron_id = j.value("target_neuron_id", 0);
            o.mode = str_to_decode_mode(j.value("mode", "SpikeCount"));
            o.window_ms = j.value("window_ms", 50.0f);
            o.threshold = j.value("threshold", 3.0f);
            session_.push_command(o);
        }
        else if (type == "SIM_CONTROL") {
            std::string action = j.value("action", "PAUSE");
            CmdSimControl c;
            if (action == "PLAY") c.action = CmdSimControl::Action::Play;
            else if (action == "PAUSE") c.action = CmdSimControl::Action::Pause;
            else if (action == "STEP") c.action = CmdSimControl::Action::Step;
            else if (action == "RESET") c.action = CmdSimControl::Action::Reset;
            else if (action == "CLEAR_ALL") c.action = CmdSimControl::Action::ClearAll;

            c.step_count = j.value("step_count", 1);
            c.speed_multiplier = j.value("speed", 1.0f);
            session_.push_command(c);
        }
        else if (type == "EXPORT_CIRCUIT") {
            std::string exported = CircuitSerializer::export_json(session_);
            json reply;
            reply["type"] = "CIRCUIT_EXPORTED";
            reply["circuit_json"] = exported;
            pimpl_->broadcast(reply.dump());
        }
        else if (type == "IMPORT_CIRCUIT") {
            std::string circuit_json = j.value("circuit_json", "");
            std::string err;
            bool ok = CircuitSerializer::import_json(session_, circuit_json, err);
            json reply;
            reply["type"] = "CIRCUIT_IMPORTED";
            reply["success"] = ok;
            if (!ok) reply["error"] = err;
            pimpl_->broadcast(reply.dump());
        }
        else if (type == "RUN_HOPFIELD_HFY") {
            HopfieldConfig cfg;
            cfg.eval_duration_ms = j.value("eval_duration_ms", 120.0f);
            cfg.bin_window_ms = j.value("bin_window_ms", 15.0f);
            cfg.beta_inverse_temp = j.value("beta_inverse_temp", 2.0f);
            cfg.hebbian_blend = j.value("hebbian_blend", 0.50f);
            cfg.learning_rate = j.value("learning_rate", 0.25f);
            cfg.apply_optimized_weights = j.value("apply_optimized_weights", false);

            auto hfy = session_.run_hopfield_analysis(cfg);

            json reply;
            reply["type"] = "HOPFIELD_HFY_RESULT";
            reply["wall_time_ms"] = hfy.wall_time_ms;
            reply["num_bins_evaluated"] = hfy.num_bins_evaluated;
            reply["current_hopfield_energy"] = hfy.current_hopfield_energy;
            reply["current_hfy_energy"] = hfy.current_hfy_energy;
            reply["optimal_hfy_energy"] = hfy.optimal_hfy_energy;
            reply["energy_reduction_pct"] = hfy.energy_reduction_pct;
            reply["node_ids"] = hfy.node_ids;
            reply["hebbian_matrix"] = hfy.hebbian_matrix;
            reply["coupling_matrix"] = hfy.coupling_matrix;
            reply["energy_trajectory_times_ms"] = hfy.energy_trajectory_times_ms;
            reply["energy_trajectory_values"] = hfy.energy_trajectory_values;
            reply["weights_updated"] = hfy.weights_updated;

            json attr_arr = json::array();
            for (const auto& a : hfy.attractors) {
                attr_arr.push_back({
                    {"state_index", a.state_index},
                    {"pattern", a.pattern},
                    {"hopfield_energy", a.hopfield_energy},
                    {"hfy_energy", a.hfy_energy},
                    {"basin_fraction", a.basin_fraction},
                    {"is_global_minimum", a.is_global_minimum}
                });
            }
            reply["attractors"] = attr_arr;

            json sweep_arr = json::array();
            for (const auto& pt : hfy.nutrient_stimulus_sweep) {
                sweep_arr.push_back({
                    {"nutrient_saturation", pt.nutrient_saturation},
                    {"stimulus_amplitude_pa", pt.stimulus_amplitude_pa},
                    {"mean_hfy_energy", pt.mean_hfy_energy},
                    {"metabolic_cost", pt.metabolic_cost},
                    {"mean_theta", pt.mean_theta},
                    {"mean_goldman_mv", pt.mean_goldman_mv},
                    {"firing_rate_hz", pt.firing_rate_hz}
                });
            }
            reply["nutrient_stimulus_sweep"] = sweep_arr;

            json nodes_arr = json::array();
            for (const auto& ns : hfy.node_stats) {
                nodes_arr.push_back({
                    {"node_id", ns.node_id},
                    {"mean_goldman_mv", ns.mean_goldman_mv},
                    {"min_goldman_mv", ns.min_goldman_mv},
                    {"max_goldman_mv", ns.max_goldman_mv},
                    {"mean_theta", ns.mean_theta},
                    {"na_in_mm", ns.na_in_mm},
                    {"k_out_mm", ns.k_out_mm},
                    {"p_k", ns.p_k},
                    {"p_na", ns.p_na},
                    {"p_cl", ns.p_cl},
                    {"mean_firing_rate_hz", ns.mean_firing_rate_hz},
                    {"mean_glucose", ns.mean_glucose},
                    {"metabolic_energy_used", ns.metabolic_energy_used}
                });
            }
            reply["node_stats"] = nodes_arr;

            json edges_arr = json::array();
            for (const auto& es : hfy.edge_stats) {
                edges_arr.push_back({
                    {"edge_id", es.edge_id},
                    {"source_id", es.source_id},
                    {"target_id", es.target_id},
                    {"current_weight", es.current_weight},
                    {"hebbian_correlation", es.hebbian_correlation},
                    {"recommended_weight", es.recommended_weight},
                    {"energy_contribution", es.energy_contribution}
                });
            }
            reply["edge_stats"] = edges_arr;

            pimpl_->broadcast(reply.dump());
        }
    } catch (const std::exception& e) {
        std::cerr << "[WS Server] Error processing message: " << e.what() << std::endl;
    }
}

} // namespace neuro
