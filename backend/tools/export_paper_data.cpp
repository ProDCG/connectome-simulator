#include "neuro/session.hpp"
#include "neuro/hopfield_hfy.hpp"
#include "neuro/engine.hpp"
#include <nlohmann/json.hpp>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <vector>
#include <string>
#include <cmath>

using json = nlohmann::json;

static json serialize_hopfield_result(const neuro::HopfieldResult& res, const std::vector<neuro::EdgeDescriptor>& edges_after) {
    json j;
    j["wall_time_ms"] = res.wall_time_ms;
    j["num_bins_evaluated"] = res.num_bins_evaluated;
    j["current_hopfield_energy"] = res.current_hopfield_energy;
    j["current_hfy_energy"] = res.current_hfy_energy;
    j["optimal_hfy_energy"] = res.optimal_hfy_energy;
    j["energy_reduction_pct"] = res.energy_reduction_pct;
    j["node_ids"] = res.node_ids;
    j["hebbian_matrix"] = res.hebbian_matrix;
    j["coupling_matrix"] = res.coupling_matrix;
    j["energy_trajectory_times_ms"] = res.energy_trajectory_times_ms;
    j["energy_trajectory_values"] = res.energy_trajectory_values;
    j["weights_updated"] = res.weights_updated;

    json attr_arr = json::array();
    for (const auto& a : res.attractors) {
        attr_arr.push_back({
            {"state_index", a.state_index},
            {"pattern", a.pattern},
            {"hopfield_energy", a.hopfield_energy},
            {"hfy_energy", a.hfy_energy},
            {"basin_fraction", a.basin_fraction},
            {"is_global_minimum", a.is_global_minimum}
        });
    }
    j["attractors"] = attr_arr;

    json sweep_arr = json::array();
    for (const auto& pt : res.nutrient_stimulus_sweep) {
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
    j["nutrient_stimulus_sweep"] = sweep_arr;

    json nodes_arr = json::array();
    for (const auto& ns : res.node_stats) {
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
    j["node_stats"] = nodes_arr;

    json edges_arr = json::array();
    for (const auto& es : res.edge_stats) {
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
    j["edge_stats"] = edges_arr;

    json edges_topo = json::array();
    for (const auto& e : edges_after) {
        edges_topo.push_back({
            {"id", e.id},
            {"source", e.source_id},
            {"target", e.target_id},
            {"weight", e.weight},
            {"diameter_um", e.diameter_um},
            {"distance_um", e.distance_um},
            {"delay_ms", e.delay_ms}
        });
    }
    j["edges_topology"] = edges_topo;
    return j;
}

static json record_session_traces(neuro::Session& session, float duration_ms, float sample_dt_ms) {
    size_t steps_per_sample = static_cast<size_t>(std::max(1.0f, std::round(sample_dt_ms / session.dt_ms())));
    size_t num_samples = static_cast<size_t>(std::round(duration_ms / sample_dt_ms));

    auto nodes = session.get_nodes();
    size_t N = nodes.size();

    json times = json::array();
    json hop_e = json::array();
    json met_p = json::array();
    std::vector<json> v_traces(N, json::array());
    std::vector<json> glc_traces(N, json::array());
    std::vector<json> trans_traces(N, json::array());
    std::vector<json> goldman_traces(N, json::array());
    std::vector<json> theta_traces(N, json::array());
    std::vector<json> spike_times(N, json::array());

    for (size_t s = 0; s < num_samples; ++s) {
        auto tel = session.step_frame(steps_per_sample);
        times.push_back(tel.time_ms);
        hop_e.push_back(tel.hopfield_energy);
        met_p.push_back(tel.metabolic_power);

        for (size_t i = 0; i < N; ++i) {
            v_traces[i].push_back(i < tel.sampled_voltages.size() ? tel.sampled_voltages[i] : -65.0f);
            glc_traces[i].push_back(i < tel.sampled_glucose.size() ? tel.sampled_glucose[i] : 1.0f);
            trans_traces[i].push_back(i < tel.sampled_transmitters.size() ? tel.sampled_transmitters[i] : 0.0f);
            goldman_traces[i].push_back(i < tel.sampled_goldman_mv.size() ? tel.sampled_goldman_mv[i] : -69.28f);
            theta_traces[i].push_back(i < tel.sampled_theta.size() ? tel.sampled_theta[i] : 1.28f);
        }
        for (uint32_t uid : tel.spiked_indices) {
            for (size_t i = 0; i < N; ++i) {
                if (nodes[i].id == uid) {
                    spike_times[i].push_back(tel.time_ms);
                }
            }
        }
    }

    json neurons_json = json::array();
    for (size_t i = 0; i < N; ++i) {
        std::string ntype = (nodes[i].type == neuro::NeuronType::Inhibitory) ? "Inhibitory"
                          : (nodes[i].type == neuro::NeuronType::Pacemaker) ? "Pacemaker"
                                                                            : "Excitatory";
        neurons_json.push_back({
            {"id", nodes[i].id},
            {"type", ntype},
            {"position", {nodes[i].position.x, nodes[i].position.y, nodes[i].position.z}},
            {"voltages_mv", v_traces[i]},
            {"glucose", glc_traces[i]},
            {"transmitters", trans_traces[i]},
            {"goldman_mv", goldman_traces[i]},
            {"theta", theta_traces[i]},
            {"spike_times_ms", spike_times[i]},
            {"spike_count", spike_times[i].size()}
        });
    }

    return {
        {"times_ms", times},
        {"hopfield_energy", hop_e},
        {"metabolic_power", met_p},
        {"neurons", neurons_json}
    };
}

static json run_isolated_metabolic_trace(float glc_max, float duration_ms = 150.0f) {
    float dt = 0.01f;
    neuro::SimulationEngine engine(dt, 0.5f);
    neuro::IzhikevichParams izh;
    neuro::LocalChemParams chem;
    chem.glc_max = glc_max;
    chem.glc_cost_per_spike = 0.14f;
    chem.glc_replenish_rate = 0.025f;
    chem.glc_crit = 0.22f;
    chem.pump_rate = 0.06f;

    engine.neurons().add_neuron(neuro::NeuronType::Excitatory, izh, chem, {0.0f, 0.0f, 0.0f});
    engine.stimulus().set_channel({0, neuro::StimulusWaveform::DCCurrent, 35.0f, 0.0f, 0.5f, 0.0f, true});

    size_t steps_per_sample = 25; // 0.25 ms
    size_t total_samples = static_cast<size_t>(std::round(duration_ms / 0.25f));

    json times = json::array();
    json v_arr = json::array();
    json glc_arr = json::array();
    json gate_arr = json::array();
    json na_arr = json::array();
    json k_out_arr = json::array();
    json goldman_arr = json::array();
    json theta_arr = json::array();
    json spike_times = json::array();

    for (size_t s = 0; s < total_samples; ++s) {
        bool spiked_win = false;
        for (size_t k = 0; k < steps_per_sample; ++k) {
            engine.step();
            if (engine.neurons().spiked()[0]) {
                spiked_win = true;
                spike_times.push_back(engine.current_time_ms());
            }
        }
        times.push_back(engine.current_time_ms());
        v_arr.push_back(spiked_win ? 30.0f : engine.neurons().v()[0]);
        glc_arr.push_back(engine.neurons().C_glc()[0]);
        gate_arr.push_back(engine.neurons().metabolic_gate()[0]);
        na_arr.push_back(engine.neurons().Na_in()[0]);
        k_out_arr.push_back(engine.neurons().K_out()[0]);
        goldman_arr.push_back(engine.neurons().goldman_mV()[0]);
        theta_arr.push_back(engine.neurons().theta()[0]);
    }

    return {
        {"glc_max", glc_max},
        {"times_ms", times},
        {"voltages_mv", v_arr},
        {"glucose", glc_arr},
        {"metabolic_gate", gate_arr},
        {"na_in_mm", na_arr},
        {"k_out_mm", k_out_arr},
        {"goldman_mv", goldman_arr},
        {"theta", theta_arr},
        {"spike_times_ms", spike_times},
        {"total_spikes", spike_times.size()}
    };
}

int main(int argc, char* argv[]) {
    std::string out_path = "/home/opc/math4025/math4025-connectome-work/paper_assets/sim_data.json";
    if (argc > 1) {
        out_path = argv[1];
    }

    std::filesystem::path p(out_path);
    if (p.has_parent_path()) {
        std::filesystem::create_directories(p.parent_path());
    }

    json root;

    // ------------------------------------------------------------------
    // Exp 1: 4-Neuron Cortical Relay & Inhibitory Gate Demo + 4 Epochs
    // ------------------------------------------------------------------
    {
        neuro::Session session(0.01f, 0.5f);
        session.push_command(neuro::CmdPlaceNeuron{{1, neuro::NeuronType::Excitatory, {}, {}, {-42.0f, 0.0f, 0.0f}}});
        session.push_command(neuro::CmdPlaceNeuron{{2, neuro::NeuronType::Excitatory, {}, {}, {0.0f, 0.0f, -22.0f}}});
        session.push_command(neuro::CmdPlaceNeuron{{3, neuro::NeuronType::Inhibitory, {}, {}, {0.0f, 0.0f, 22.0f}}});
        session.push_command(neuro::CmdPlaceNeuron{{4, neuro::NeuronType::Excitatory, {}, {}, {42.0f, 0.0f, 0.0f}}});

        session.push_command(neuro::CmdConnectEdge{{1, 1, 2, 34.0f, 0.90f, 0.0f, 0.65f}});
        session.push_command(neuro::CmdConnectEdge{{2, 2, 4, 32.0f, 0.85f, 0.0f, 0.65f}});
        session.push_command(neuro::CmdConnectEdge{{3, 2, 3, 15.0f, 0.65f, 0.0f, 0.75f}});
        session.push_command(neuro::CmdConnectEdge{{4, 3, 4, 24.0f, 0.60f, 0.0f, 1.40f}});
        session.push_command(neuro::CmdConnectEdge{{5, 1, 4, 28.0f, 0.80f, 0.0f, 1.15f}});

        session.push_command(neuro::CmdSetStimulus{1, neuro::StimulusWaveform::PulseTrain, 32.0f, 50.0f, 0.65f, 0.0f, true});
        session.push_command(neuro::CmdSetOutputRule{4, neuro::OutputDecodeMode::SpikeCount, 50.0f, 2.0f});

        json traces = record_session_traces(session, 160.0f, 0.25f);

        neuro::HopfieldConfig cfg;
        cfg.eval_duration_ms = 160.0f;
        cfg.bin_window_ms = 20.0f;
        cfg.beta_inverse_temp = 2.0f;
        cfg.hebbian_blend = 0.50f;
        cfg.learning_rate = 0.30f;

        json epochs = json::array();
        for (int ep = 0; ep < 4; ++ep) {
            auto edges_used = session.get_edges();
            cfg.apply_optimized_weights = (ep < 3);
            auto res = session.run_hopfield_analysis(cfg);
            json ep_j = serialize_hopfield_result(res, edges_used);
            ep_j["epoch"] = ep;
            epochs.push_back(ep_j);
        }

        root["exp1_4neuron"] = {
            {"traces", traces},
            {"epochs", epochs}
        };
    }

    // ------------------------------------------------------------------
    // Exp 2: 3-Neuron Paper Walkthrough Circuit (Before & After Opt)
    // ------------------------------------------------------------------
    {
        neuro::Session session(0.01f, 0.5f);
        session.push_command(neuro::CmdPlaceNeuron{{1, neuro::NeuronType::Excitatory, {}, {}, {-32.0f, 0.0f, -14.0f}}});
        session.push_command(neuro::CmdPlaceNeuron{{2, neuro::NeuronType::Inhibitory, {}, {}, {0.0f, 0.0f, 20.0f}}});
        session.push_command(neuro::CmdPlaceNeuron{{3, neuro::NeuronType::Excitatory, {}, {}, {32.0f, 0.0f, -14.0f}}});

        session.push_command(neuro::CmdConnectEdge{{1, 1, 2, 12.0f, 0.65f, 0.0f, 0.65f}});
        session.push_command(neuro::CmdConnectEdge{{2, 2, 3, 24.0f, 0.70f, 0.0f, 0.60f}});
        session.push_command(neuro::CmdConnectEdge{{3, 1, 3, 34.0f, 1.10f, 0.0f, 0.55f}});

        session.push_command(neuro::CmdSetStimulus{1, neuro::StimulusWaveform::PulseTrain, 32.0f, 50.0f, 0.65f, 0.0f, true});
        session.push_command(neuro::CmdSetOutputRule{3, neuro::OutputDecodeMode::SpikeCount, 50.0f, 2.0f});

        json traces = record_session_traces(session, 160.0f, 0.25f);

        neuro::HopfieldConfig cfg;
        cfg.eval_duration_ms = 160.0f;
        cfg.bin_window_ms = 20.0f;
        cfg.beta_inverse_temp = 2.0f;
        cfg.hebbian_blend = 0.50f;
        cfg.learning_rate = 0.30f;

        json epochs = json::array();
        for (int ep = 0; ep < 4; ++ep) {
            auto edges_used = session.get_edges();
            cfg.apply_optimized_weights = (ep < 3);
            auto res = session.run_hopfield_analysis(cfg);
            json ep_j = serialize_hopfield_result(res, edges_used);
            ep_j["epoch"] = ep;
            epochs.push_back(ep_j);
        }

        root["exp2_3neuron"] = {
            {"traces", traces},
            {"epochs", epochs}
        };
    }

    // ------------------------------------------------------------------
    // Exp 3: Real C++20 Energy Relaxation Regimes (Nutrient x Stimulus)
    // ------------------------------------------------------------------
    {
        struct RegimeSpec {
            std::string label;
            float glc_max;
            float stim_pa;
        };
        std::vector<RegimeSpec> specs = {
            {"100% Glc, 50 pA", 1.00f, 50.0f},
            {"100% Glc, 30 pA", 1.00f, 30.0f},
            {"55% Glc, 20 pA",  0.55f, 20.0f},
            {"25% Glc, 20 pA",  0.25f, 20.0f},
        };
        json regimes_json = json::array();
        for (const auto& sp : specs) {
            neuro::Session reg_sess(0.01f, 0.5f);
            neuro::LocalChemParams ch;
            ch.glc_max = sp.glc_max;
            reg_sess.push_command(neuro::CmdPlaceNeuron{{1, neuro::NeuronType::Excitatory, {}, ch, {-42.0f, 0.0f, 0.0f}}});
            reg_sess.push_command(neuro::CmdPlaceNeuron{{2, neuro::NeuronType::Excitatory, {}, ch, {0.0f, 0.0f, -22.0f}}});
            reg_sess.push_command(neuro::CmdPlaceNeuron{{3, neuro::NeuronType::Inhibitory, {}, ch, {0.0f, 0.0f, 22.0f}}});
            reg_sess.push_command(neuro::CmdPlaceNeuron{{4, neuro::NeuronType::Excitatory, {}, ch, {42.0f, 0.0f, 0.0f}}});

            reg_sess.push_command(neuro::CmdConnectEdge{{1, 1, 2, 34.0f, 0.90f, 0.0f, 0.65f}});
            reg_sess.push_command(neuro::CmdConnectEdge{{2, 2, 4, 32.0f, 0.85f, 0.0f, 0.65f}});
            reg_sess.push_command(neuro::CmdConnectEdge{{3, 2, 3, 15.0f, 0.65f, 0.0f, 0.75f}});
            reg_sess.push_command(neuro::CmdConnectEdge{{4, 3, 4, 24.0f, 0.60f, 0.0f, 1.40f}});
            reg_sess.push_command(neuro::CmdConnectEdge{{5, 1, 4, 28.0f, 0.80f, 0.0f, 1.15f}});

            reg_sess.push_command(neuro::CmdSetStimulus{1, neuro::StimulusWaveform::DCCurrent, sp.stim_pa, 50.0f, 0.65f, 0.0f, true});
            neuro::HopfieldConfig cfg;
            cfg.eval_duration_ms = 160.0f;
            cfg.bin_window_ms = 20.0f;
            cfg.beta_inverse_temp = 2.0f;
            cfg.hebbian_blend = 0.50f;
            cfg.learning_rate = 0.30f;
            cfg.apply_optimized_weights = false;

            auto res = reg_sess.run_hopfield_analysis(cfg);
            regimes_json.push_back({
                {"label", sp.label},
                {"glc_max", sp.glc_max},
                {"stim_pa", sp.stim_pa},
                {"energy_trajectory_times_ms", res.energy_trajectory_times_ms},
                {"energy_trajectory_values", res.energy_trajectory_values},
                {"current_hfy_energy", res.current_hfy_energy},
                {"optimal_hfy_energy", res.optimal_hfy_energy}
            });
        }
        root["exp3_regimes"] = regimes_json;
    }

    // ------------------------------------------------------------------
    // Exp 4: Well-Fed vs. Starved Neuron Bioenergetics
    // ------------------------------------------------------------------
    {
        root["exp4_metabolic"] = {
            {"well_fed", run_isolated_metabolic_trace(1.00f, 150.0f)},
            {"starved", run_isolated_metabolic_trace(0.20f, 150.0f)}
        };
    }

    // ------------------------------------------------------------------
    // Exp 5: Biophysical Axon Cable Scaling
    // ------------------------------------------------------------------
    {
        std::vector<float> diams = {0.25f, 0.60f, 1.20f, 2.00f};
        json curves = json::array();
        for (float d : diams) {
            json pts = json::array();
            for (float L = 50.0f; L <= 600.0f + 0.1f; L += 25.0f) {
                pts.push_back({
                    {"distance_um", L},
                    {"delay_ms", neuro::biophysics::calculate_axon_delay_ms(L, d)},
                    {"attenuation", neuro::biophysics::calculate_cable_attenuation(L, d)}
                });
            }
            curves.push_back({
                {"diameter_um", d},
                {"velocity_mm_per_ms", neuro::biophysics::CABLE_VELOCITY_K * std::sqrt(d)},
                {"points", pts}
            });
        }
        root["exp5_cable"] = curves;
    }

    std::ofstream out(out_path);
    out << root.dump(2);
    out.close();

    std::cout << "Exported C++ simulation data successfully to: " << out_path << std::endl;
    return 0;
}
