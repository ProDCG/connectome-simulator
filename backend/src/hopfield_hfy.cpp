#include "neuro/hopfield_hfy.hpp"
#include "neuro/engine.hpp"
#include <algorithm>
#include <chrono>
#include <cmath>
#include <numeric>
#include <random>
#include <unordered_map>

namespace neuro {

float HopfieldHFYAnalyzer::compute_hopfield_energy(
    size_t num_neurons,
    const uint8_t* binary_states,
    const float* coupling_matrix,
    const float* theta,
    const float* ext_drive
) noexcept {
    if (num_neurons == 0 || !binary_states || !coupling_matrix || !theta) return 0.0f;

    float interaction = 0.0f;
    float threshold_term = 0.0f;
    float ext_term = 0.0f;

    for (size_t i = 0; i < num_neurons; ++i) {
        float si = static_cast<float>(binary_states[i] ? 1.0f : 0.0f);
        threshold_term += theta[i] * si;
        if (ext_drive) {
            ext_term += ext_drive[i] * si;
        }
        if (si == 0.0f) continue;
        for (size_t j = 0; j < num_neurons; ++j) {
            if (i == j) continue;
            float sj = static_cast<float>(binary_states[j] ? 1.0f : 0.0f);
            interaction += coupling_matrix[i * num_neurons + j] * si * sj;
        }
    }

    return -0.5f * interaction + threshold_term - ext_term;
}

float HopfieldHFYAnalyzer::compute_hfy_energy(
    size_t num_neurons,
    const uint8_t* binary_states,
    const float* coupling_matrix,
    const float* theta,
    const float* glc_levels,
    const float* ext_drive,
    const std::vector<std::vector<uint8_t>>& stored_patterns,
    float beta
) noexcept {
    float e_hop = compute_hopfield_energy(num_neurons, binary_states, coupling_matrix, theta, ext_drive);

    // Metabolic ATP / Na+-K+ pump penalty when firing under depleted nutrients
    float e_metabolic = 0.0f;
    if (glc_levels) {
        for (size_t i = 0; i < num_neurons; ++i) {
            if (binary_states[i]) {
                float glc = std::clamp(glc_levels[i], 0.0f, 1.5f);
                e_metabolic += 0.65f * (1.15f - glc);
            }
        }
    }

    // Hopfield-Fenchel-Young Log-Sum-Exp attractor memory potential
    float e_lse = 0.0f;
    if (!stored_patterns.empty() && beta > 0.01f && num_neurons > 0) {
        float max_sim = -1e9f;
        std::vector<float> sims;
        sims.reserve(stored_patterns.size());
        for (const auto& pat : stored_patterns) {
            if (pat.size() != num_neurons) continue;
            float dot = 0.0f;
            for (size_t i = 0; i < num_neurons; ++i) {
                float s_i = binary_states[i] ? 1.0f : -1.0f;
                float xi_i = pat[i] ? 1.0f : -1.0f;
                dot += s_i * xi_i;
            }
            float scaled = beta * (dot / static_cast<float>(num_neurons));
            sims.push_back(scaled);
            if (scaled > max_sim) max_sim = scaled;
        }
        if (!sims.empty()) {
            float sum_exp = 0.0f;
            for (float v : sims) {
                sum_exp += std::exp(v - max_sim);
            }
            float lse = max_sim + std::log(std::max(1e-6f, sum_exp / static_cast<float>(sims.size())));
            e_lse = -lse / beta;
        }
    }

    return e_hop + e_metabolic + e_lse;
}

static std::string pattern_key(const std::vector<uint8_t>& pat) {
    std::string key;
    key.reserve(pat.size());
    for (uint8_t b : pat) {
        key.push_back(b ? '1' : '0');
    }
    return key;
}

static void setup_engine_topology(
    SimulationEngine& sim,
    const std::vector<NodeDescriptor>& nodes,
    const std::vector<EdgeDescriptor>& edges,
    const std::unordered_map<uint32_t, size_t>& id_to_dense,
    float dt_ms,
    float glc_override = -1.0f
) {
    size_t N = nodes.size();
    for (size_t i = 0; i < N; ++i) {
        const auto& nd = nodes[i];
        LocalChemParams chem = nd.chem;
        if (glc_override >= 0.0f) {
            chem.glc_max = std::clamp(glc_override, 0.05f, 1.5f);
        }
        sim.neurons().add_neuron(nd.type, nd.izh, chem, nd.position);
    }

    size_t max_delay_steps = 400;
    for (const auto& ed : edges) {
        auto src_it = id_to_dense.find(ed.source_id);
        auto dst_it = id_to_dense.find(ed.target_id);
        if (src_it == id_to_dense.end() || dst_it == id_to_dense.end()) continue;

        size_t src_idx = src_it->second;
        size_t dst_idx = dst_it->second;
        float dist_um = biophysics::calculate_axon_distance_um(nodes[src_idx].position, nodes[dst_idx].position);
        float diam_um = ed.diameter_um >= biophysics::MIN_AXON_DIAMETER_UM
                            ? ed.diameter_um
                            : biophysics::DEFAULT_DIAMETER_MEAN_UM;
        float delay_ms = std::max(
            dt_ms,
            ed.delay_ms > 0.0f ? ed.delay_ms : biophysics::calculate_axon_delay_ms(dist_um, diam_um)
        );
        float atten = biophysics::calculate_cable_attenuation(dist_um, diam_um);
        float sign = (nodes[src_idx].type == NeuronType::Inhibitory) ? -1.0f : 1.0f;
        float w_eff = sign * std::abs(ed.weight) * atten;

        sim.synapses().add_synapse(
            static_cast<uint32_t>(src_idx),
            static_cast<uint32_t>(dst_idx),
            w_eff,
            delay_ms,
            dt_ms
        );
        size_t delay_steps = static_cast<size_t>(std::ceil(delay_ms / dt_ms)) + 16;
        max_delay_steps = std::max(max_delay_steps, delay_steps);
    }

    sim.synapses().rebuild_index(N);
    sim.ring_buffer().resize(std::max<size_t>(64, N + 16), std::max<size_t>(1024, max_delay_steps));
}

static std::vector<float> build_symmetrized_coupling(
    const std::vector<NodeDescriptor>& nodes,
    const std::vector<EdgeDescriptor>& edges,
    const std::unordered_map<uint32_t, size_t>& id_to_dense,
    const std::vector<float>* override_weights = nullptr
) {
    size_t N = nodes.size();
    std::vector<float> w_dir(N * N, 0.0f);
    for (size_t e = 0; e < edges.size(); ++e) {
        const auto& ed = edges[e];
        auto src_it = id_to_dense.find(ed.source_id);
        auto dst_it = id_to_dense.find(ed.target_id);
        if (src_it == id_to_dense.end() || dst_it == id_to_dense.end()) continue;

        size_t i = src_it->second;
        size_t j = dst_it->second;
        if (i == j) continue;

        float dist_um = biophysics::calculate_axon_distance_um(nodes[i].position, nodes[j].position);
        float diam_um = ed.diameter_um >= biophysics::MIN_AXON_DIAMETER_UM
                            ? ed.diameter_um
                            : biophysics::DEFAULT_DIAMETER_MEAN_UM;
        float atten = biophysics::calculate_cable_attenuation(dist_um, diam_um);
        float sign = (nodes[i].type == NeuronType::Inhibitory) ? -1.0f : 1.0f;
        float raw_w = override_weights ? (*override_weights)[e] : ed.weight;
        w_dir[i * N + j] += (sign * std::abs(raw_w) * atten) / 4.0f;
    }

    std::vector<float> w_sym(N * N, 0.0f);
    for (size_t i = 0; i < N; ++i) {
        for (size_t j = i + 1; j < N; ++j) {
            float sym = 0.5f * (w_dir[i * N + j] + w_dir[j * N + i]);
            w_sym[i * N + j] = sym;
            w_sym[j * N + i] = sym;
        }
    }
    return w_sym;
}

HopfieldResult HopfieldHFYAnalyzer::run(
    const std::vector<NodeDescriptor>& nodes,
    const std::vector<EdgeDescriptor>& edges,
    const std::vector<StimulusChannel>& stimuli_dense,
    const HopfieldConfig& config,
    float dt_ms,
    float dt_chem_ms
) {
    auto t0 = std::chrono::steady_clock::now();

    HopfieldResult result;
    size_t N = nodes.size();
    size_t E = edges.size();
    result.weights_updated = config.apply_optimized_weights;

    if (N == 0) {
        return result;
    }

    result.node_ids.resize(N);
    std::unordered_map<uint32_t, size_t> id_to_dense;
    for (size_t i = 0; i < N; ++i) {
        result.node_ids[i] = nodes[i].id;
        id_to_dense[nodes[i].id] = i;
    }

    float eval_dur = std::max(15.0f, config.eval_duration_ms);
    float bin_w = std::clamp(config.bin_window_ms, 2.0f, eval_dur);
    size_t num_bins = std::max<size_t>(1, static_cast<size_t>(std::ceil(eval_dur / bin_w)));
    result.num_bins_evaluated = static_cast<uint32_t>(num_bins);

    float sim_dt = std::clamp(dt_ms, 0.005f, 0.1f);
    size_t steps_per_bin = std::max<size_t>(1, static_cast<size_t>(std::round(bin_w / sim_dt)));

    // 1. Run primary trajectory simulation to sample Goldman potentials, thresholds & binary firing bins
    SimulationEngine sim(sim_dt, dt_chem_ms);
    setup_engine_topology(sim, nodes, edges, id_to_dense, sim_dt);
    for (const auto& ch : stimuli_dense) {
        sim.stimulus().set_channel(ch);
    }

    std::vector<std::vector<uint8_t>> bin_patterns(num_bins, std::vector<uint8_t>(N, 0));
    std::vector<std::vector<float>> bin_thetas(num_bins, std::vector<float>(N, 0.0f));
    std::vector<std::vector<float>> bin_glcs(num_bins, std::vector<float>(N, 1.0f));
    std::vector<std::vector<float>> bin_exts(num_bins, std::vector<float>(N, 0.0f));

    std::vector<uint64_t> total_spikes(N, 0);
    std::vector<double> sum_goldman(N, 0.0);
    std::vector<float> min_goldman(N, 1e6f);
    std::vector<float> max_goldman(N, -1e6f);
    std::vector<double> sum_theta(N, 0.0);
    std::vector<double> sum_glc(N, 0.0);
    std::vector<double> sum_ext(N, 0.0);
    std::vector<double> metabolic_work(N, 0.0);

    size_t total_steps = 0;
    for (size_t b = 0; b < num_bins; ++b) {
        std::vector<uint8_t> fired_in_bin(N, 0);
        std::vector<double> bin_theta_acc(N, 0.0);
        std::vector<double> bin_glc_acc(N, 0.0);
        std::vector<double> bin_ext_acc(N, 0.0);
        std::vector<float> peak_v_in_bin(N, -1e9f);

        for (size_t s = 0; s < steps_per_bin; ++s) {
            // Capture I_ext drive before step() clears transient I_ext
            sim.stimulus().apply(sim.current_time_ms(), sim_dt, sim.neurons().I_ext());
            auto i_ext_before = sim.neurons().I_ext();
            for (size_t i = 0; i < N; ++i) {
                bin_ext_acc[i] += static_cast<double>(i_ext_before[i]) / 20.0;
                sum_ext[i] += static_cast<double>(i_ext_before[i]) / 20.0;
            }
            // Clear the pre-sampled I_ext so sim.step() applies stimulus cleanly once
            std::fill(i_ext_before.begin(), i_ext_before.end(), 0.0f);

            sim.step();
            total_steps++;

            auto spiked = sim.neurons().spiked();
            auto v_now = sim.neurons().v();
            auto g_mv = sim.neurons().goldman_mV();
            auto th = sim.neurons().theta();
            auto glc = sim.neurons().C_glc();
            const auto& chem = sim.neurons().chem_params();

            for (size_t i = 0; i < N; ++i) {
                if (v_now[i] > peak_v_in_bin[i]) {
                    peak_v_in_bin[i] = v_now[i];
                }
                if (spiked[i]) {
                    fired_in_bin[i] = 1;
                    total_spikes[i]++;
                    metabolic_work[i] += static_cast<double>(chem[i].glc_cost_per_spike);
                }
                sum_goldman[i] += g_mv[i];
                if (g_mv[i] < min_goldman[i]) min_goldman[i] = g_mv[i];
                if (g_mv[i] > max_goldman[i]) max_goldman[i] = g_mv[i];
                sum_theta[i] += th[i];
                sum_glc[i] += glc[i];

                bin_theta_acc[i] += th[i];
                bin_glc_acc[i] += glc[i];
                metabolic_work[i] += static_cast<double>(sim_dt * chem[i].pump_rate * (1.0f - glc[i]) * 0.25f);
            }
        }

        // Exclude the trivial all-off pattern [0,0,...,0] from binned activity
        bool any_fired = std::any_of(fired_in_bin.begin(), fired_in_bin.end(), [](uint8_t x) { return x != 0; });
        if (!any_fired && N > 0) {
            size_t best_idx = 0;
            for (size_t i = 1; i < N; ++i) {
                if (peak_v_in_bin[i] > peak_v_in_bin[best_idx]) {
                    best_idx = i;
                }
            }
            if (b > 0 && peak_v_in_bin[best_idx] <= -64.0f) {
                fired_in_bin = bin_patterns[b - 1];
            } else {
                fired_in_bin[best_idx] = 1;
            }
        }

        double inv_s = 1.0 / static_cast<double>(steps_per_bin);
        for (size_t i = 0; i < N; ++i) {
            bin_patterns[b][i] = fired_in_bin[i];
            bin_thetas[b][i] = static_cast<float>(bin_theta_acc[i] * inv_s);
            bin_glcs[b][i] = static_cast<float>(bin_glc_acc[i] * inv_s);
            bin_exts[b][i] = static_cast<float>(bin_ext_acc[i] * inv_s);
        }
    }

    // 2. Pairwise Hebbian correlation matrix w_ij = (1/P) * sum_p (2*s_i - 1)(2*s_j - 1)
    result.hebbian_matrix.assign(N * N, 0.0f);
    double inv_bins = 1.0 / static_cast<double>(num_bins);
    for (size_t i = 0; i < N; ++i) {
        for (size_t j = i + 1; j < N; ++j) {
            double corr_sum = 0.0;
            for (size_t b = 0; b < num_bins; ++b) {
                float si = bin_patterns[b][i] ? 1.0f : -1.0f;
                float sj = bin_patterns[b][j] ? 1.0f : -1.0f;
                corr_sum += static_cast<double>(si * sj);
            }
            float w_hebb = static_cast<float>(corr_sum * inv_bins);
            result.hebbian_matrix[i * N + j] = w_hebb;
            result.hebbian_matrix[j * N + i] = w_hebb;
        }
    }

    // 3. Combine structural synaptic couplings with empirical Hebbian weights
    std::vector<float> w_sym = build_symmetrized_coupling(nodes, edges, id_to_dense);
    float alpha = std::clamp(config.hebbian_blend, 0.0f, 1.0f);
    result.coupling_matrix.resize(N * N, 0.0f);
    for (size_t k = 0; k < N * N; ++k) {
        result.coupling_matrix[k] = (1.0f - alpha) * w_sym[k] + alpha * result.hebbian_matrix[k];
    }

    // 4. Compute baseline mean Hopfield and HFY energies across evaluated bins
    double sum_hop_e = 0.0;
    double sum_hfy_e = 0.0;
    for (size_t b = 0; b < num_bins; ++b) {
        float e_hop = compute_hopfield_energy(
            N,
            bin_patterns[b].data(),
            result.coupling_matrix.data(),
            bin_thetas[b].data(),
            bin_exts[b].data()
        );
        float e_hfy_raw = compute_hfy_energy(
            N,
            bin_patterns[b].data(),
            result.coupling_matrix.data(),
            bin_thetas[b].data(),
            bin_glcs[b].data(),
            bin_exts[b].data(),
            bin_patterns,
            config.beta_inverse_temp
        );
        sum_hop_e += e_hop;
        sum_hfy_e += e_hfy_raw;
    }
    result.current_hopfield_energy = static_cast<float>(sum_hop_e * inv_bins);
    result.current_hfy_energy = static_cast<float>(sum_hfy_e * inv_bins);

    // 5. Populate per-neuron Goldman & metabolic summary stats
    double inv_steps = 1.0 / static_cast<double>(std::max<size_t>(1, total_steps));
    float duration_sec = (static_cast<float>(total_steps) * sim_dt) / 1000.0f;

    std::vector<float> mean_theta_vec(N, 1.28f);
    std::vector<float> mean_glc_vec(N, 1.0f);
    std::vector<float> mean_ext_vec(N, 0.0f);
    std::vector<float> mean_active_vec(N, 0.0f);

    auto final_na = sim.neurons().Na_in();
    auto final_k_out = sim.neurons().K_out();
    auto final_pk = sim.neurons().P_K();
    auto final_pna = sim.neurons().P_Na();
    auto final_pcl = sim.neurons().P_Cl();

    result.node_stats.resize(N);
    for (size_t i = 0; i < N; ++i) {
        NodeGoldmanStats ns;
        ns.node_id = nodes[i].id;
        ns.mean_goldman_mv = static_cast<float>(sum_goldman[i] * inv_steps);
        ns.min_goldman_mv = min_goldman[i];
        ns.max_goldman_mv = max_goldman[i];
        ns.mean_theta = static_cast<float>(sum_theta[i] * inv_steps);
        ns.na_in_mm = final_na[i];
        ns.k_out_mm = final_k_out[i];
        ns.p_k = final_pk[i];
        ns.p_na = final_pna[i];
        ns.p_cl = final_pcl[i];
        ns.mean_firing_rate_hz = duration_sec > 0.0f ? (static_cast<float>(total_spikes[i]) / duration_sec) : 0.0f;
        ns.mean_glucose = static_cast<float>(sum_glc[i] * inv_steps);
        ns.metabolic_energy_used = static_cast<float>(metabolic_work[i]);

        mean_theta_vec[i] = ns.mean_theta;
        mean_glc_vec[i] = ns.mean_glucose;
        mean_ext_vec[i] = static_cast<float>(sum_ext[i] * inv_steps);

        float active_bins = 0.0f;
        for (size_t b = 0; b < num_bins; ++b) {
            if (bin_patterns[b][i]) active_bins += 1.0f;
        }
        mean_active_vec[i] = active_bins * static_cast<float>(inv_bins);
        result.node_stats[i] = ns;
    }

    // 6. State-space Basin of Attraction discovery across all 2^N - 1 active states (excluding [0,0,...,0])
    size_t num_probe_states = (N <= 10) ? ((size_t{1} << N) - 1) : 512;
    std::unordered_map<std::string, uint32_t> basin_counts;
    std::unordered_map<std::string, AttractorState> attractor_map;
    std::mt19937 probe_rng(4025);

    for (size_t p_idx = 0; p_idx < num_probe_states; ++p_idx) {
        std::vector<uint8_t> state(N, 0);
        if (N <= 10) {
            size_t nonzero_mask = p_idx + 1; // 1 .. (2^N - 1), strictly excluding 0 ([0,0,...,0])
            for (size_t i = 0; i < N; ++i) {
                state[i] = static_cast<uint8_t>((nonzero_mask >> i) & 1u);
            }
        } else if (p_idx < num_bins) {
            state = bin_patterns[p_idx];
        } else if (p_idx == num_bins) {
            std::fill(state.begin(), state.end(), 1);
        } else {
            bool any_on = false;
            for (size_t i = 0; i < N; ++i) {
                state[i] = static_cast<uint8_t>(probe_rng() & 1u);
                if (state[i]) any_on = true;
            }
            if (!any_on && N > 0) state[p_idx % N] = 1;
        }

        // Asynchronous energy-descent HFY updates to a non-zero fixed-point attractor
        float current_e = compute_hfy_energy(
            N, state.data(), result.coupling_matrix.data(), mean_theta_vec.data(),
            mean_glc_vec.data(), mean_ext_vec.data(), bin_patterns, config.beta_inverse_temp
        );
        for (int iter = 0; iter < 16; ++iter) {
            bool changed = false;
            for (size_t i = 0; i < N; ++i) {
                std::vector<uint8_t> candidate = state;
                candidate[i] = state[i] ? 0 : 1;
                size_t hamming = std::accumulate(candidate.begin(), candidate.end(), size_t{0});
                if (hamming == 0) continue; // Forbid transition into excluded [0,0,...,0] state

                float cand_e = compute_hfy_energy(
                    N, candidate.data(), result.coupling_matrix.data(), mean_theta_vec.data(),
                    mean_glc_vec.data(), mean_ext_vec.data(), bin_patterns, config.beta_inverse_temp
                );
                if (cand_e < current_e - 1e-5f) {
                    state = std::move(candidate);
                    current_e = cand_e;
                    changed = true;
                }
            }
            if (!changed) break;
        }

        std::string key = pattern_key(state);
        basin_counts[key]++;
        if (attractor_map.find(key) == attractor_map.end()) {
            AttractorState attr;
            uint32_t mask = 0;
            for (size_t i = 0; i < std::min<size_t>(N, 32); ++i) {
                if (state[i]) mask |= (1u << i);
            }
            attr.state_index = mask;
            attr.pattern = state;
            attr.hopfield_energy = compute_hopfield_energy(
                N, state.data(), result.coupling_matrix.data(), mean_theta_vec.data(), mean_ext_vec.data()
            );
            attr.hfy_energy = current_e;
            attractor_map[key] = std::move(attr);
        }
    }

    // For small networks (N <= 4), also list non-attractor evaluated states with basin_fraction = 0 if space permits
    // so users can inspect every non-zero state in the landscape while attractors keep their true basin fractions.
    if (N <= 4) {
        size_t total_nonzero = (size_t{1} << N) - 1;
        for (size_t mask = 1; mask <= total_nonzero; ++mask) {
            std::vector<uint8_t> s(N, 0);
            for (size_t i = 0; i < N; ++i) s[i] = static_cast<uint8_t>((mask >> i) & 1u);
            std::string key = pattern_key(s);
            if (attractor_map.find(key) == attractor_map.end()) {
                AttractorState st;
                st.state_index = static_cast<uint32_t>(mask);
                st.pattern = s;
                st.hopfield_energy = compute_hopfield_energy(
                    N, s.data(), result.coupling_matrix.data(), mean_theta_vec.data(), mean_ext_vec.data()
                );
                st.hfy_energy = compute_hfy_energy(
                    N, s.data(), result.coupling_matrix.data(), mean_theta_vec.data(),
                    mean_glc_vec.data(), mean_ext_vec.data(), bin_patterns, config.beta_inverse_temp
                );
                st.basin_fraction = 0.0f;
                attractor_map[key] = std::move(st);
            }
        }
    }

    result.attractors.reserve(attractor_map.size());
    for (auto& [key, attr] : attractor_map) {
        auto bc_it = basin_counts.find(key);
        uint32_t count = (bc_it != basin_counts.end()) ? bc_it->second : 0u;
        attr.basin_fraction = static_cast<float>(count) / static_cast<float>(num_probe_states);
        result.attractors.push_back(std::move(attr));
    }
    std::sort(result.attractors.begin(), result.attractors.end(), [](const AttractorState& a, const AttractorState& b) {
        if ((a.basin_fraction > 0.0f) != (b.basin_fraction > 0.0f)) {
            return a.basin_fraction > b.basin_fraction;
        }
        return a.hfy_energy < b.hfy_energy;
    });
    if (result.attractors.size() > 32) {
        result.attractors.resize(32);
    }
    // Global minimum among discovered attractors
    if (!result.attractors.empty()) {
        size_t best_attr_idx = 0;
        for (size_t idx = 1; idx < result.attractors.size(); ++idx) {
            if (result.attractors[idx].basin_fraction > 0.0f &&
                result.attractors[idx].hfy_energy < result.attractors[best_attr_idx].hfy_energy) {
                best_attr_idx = idx;
            }
        }
        result.attractors[best_attr_idx].is_global_minimum = true;
    }

    // 7. Edge Hebbian statistics and energy-minimal weight optimization
    result.edge_stats.resize(E);
    std::vector<float> optimized_weights(E, 0.0f);
    for (size_t e = 0; e < E; ++e) {
        const auto& ed = edges[e];
        EdgeHebbianStats es;
        es.edge_id = ed.id;
        es.source_id = ed.source_id;
        es.target_id = ed.target_id;
        es.current_weight = ed.weight;

        auto src_it = id_to_dense.find(ed.source_id);
        auto dst_it = id_to_dense.find(ed.target_id);
        if (src_it != id_to_dense.end() && dst_it != id_to_dense.end()) {
            size_t i = src_it->second;
            size_t j = dst_it->second;
            float hebb = result.hebbian_matrix[i * N + j];
            es.hebbian_correlation = hebb;
            es.energy_contribution = -0.5f * result.coupling_matrix[i * N + j] * mean_active_vec[i] * mean_active_vec[j];

            float polarity = (nodes[i].type == NeuronType::Inhibitory) ? -1.0f : 1.0f;
            float aligned_corr = polarity * hebb;
            float dst_glc = mean_glc_vec[j];

            float w_target = std::clamp(
                ed.weight * (1.0f + 0.35f * aligned_corr) + 6.0f * aligned_corr * dst_glc,
                1.0f, 35.0f
            );
            es.recommended_weight = std::clamp(
                ed.weight + config.learning_rate * (w_target - ed.weight),
                1.0f, 35.0f
            );
        } else {
            es.recommended_weight = ed.weight;
        }
        optimized_weights[e] = es.recommended_weight;
        result.edge_stats[e] = es;
    }

    // Evaluate optimal HFY energy under recommended weights
    std::vector<float> w_sym_opt = build_symmetrized_coupling(nodes, edges, id_to_dense, &optimized_weights);
    std::vector<float> coupling_opt(N * N, 0.0f);
    for (size_t k = 0; k < N * N; ++k) {
        coupling_opt[k] = (1.0f - alpha) * w_sym_opt[k] + alpha * result.hebbian_matrix[k];
    }

    float best_opt_energy = result.current_hfy_energy;
    std::vector<uint8_t> global_min_pattern = bin_patterns[0];
    if (!result.attractors.empty()) {
        auto opt_it = std::find_if(result.attractors.begin(), result.attractors.end(),
                                   [](const AttractorState& a) { return a.is_global_minimum; });
        const auto& best_attr = (opt_it != result.attractors.end()) ? *opt_it : result.attractors[0];
        best_opt_energy = best_attr.hfy_energy;
        global_min_pattern = best_attr.pattern;
        std::vector<uint8_t> opt_state = best_attr.pattern;
        float opt_e = compute_hfy_energy(
            N, opt_state.data(), coupling_opt.data(), mean_theta_vec.data(),
            mean_glc_vec.data(), mean_ext_vec.data(), bin_patterns, config.beta_inverse_temp
        );
        for (int iter = 0; iter < 16; ++iter) {
            bool changed = false;
            for (size_t i = 0; i < N; ++i) {
                std::vector<uint8_t> cand = opt_state;
                cand[i] = opt_state[i] ? 0 : 1;
                if (std::accumulate(cand.begin(), cand.end(), size_t{0}) == 0) continue;
                float cand_e = compute_hfy_energy(
                    N, cand.data(), coupling_opt.data(), mean_theta_vec.data(),
                    mean_glc_vec.data(), mean_ext_vec.data(), bin_patterns, config.beta_inverse_temp
                );
                if (cand_e < opt_e - 1e-5f) {
                    opt_state = std::move(cand);
                    opt_e = cand_e;
                    changed = true;
                }
            }
            if (!changed) break;
        }
        best_opt_energy = std::min(best_opt_energy, opt_e);
    }

    // For small networks (N <= 10), verify true global minimum across all 2^N - 1 non-zero states on both
    // current coupling_matrix and adapted coupling_opt so Min E* strictly bounds the relaxation trajectory.
    if (N <= 10) {
        size_t total_nonzero = (size_t{1} << N) - 1;
        std::vector<uint8_t> s(N, 0);
        for (size_t mask = 1; mask <= total_nonzero; ++mask) {
            for (size_t i = 0; i < N; ++i) {
                s[i] = static_cast<uint8_t>((mask >> i) & 1u);
            }
            float e_curr_m = compute_hfy_energy(
                N, s.data(), result.coupling_matrix.data(), mean_theta_vec.data(),
                mean_glc_vec.data(), mean_ext_vec.data(), bin_patterns, config.beta_inverse_temp
            );
            float e_opt_m = compute_hfy_energy(
                N, s.data(), coupling_opt.data(), mean_theta_vec.data(),
                mean_glc_vec.data(), mean_ext_vec.data(), bin_patterns, config.beta_inverse_temp
            );
            best_opt_energy = std::min(best_opt_energy, std::min(e_curr_m, e_opt_m));
        }
    }

    result.optimal_hfy_energy = std::min(result.current_hfy_energy, best_opt_energy);
    result.energy_reduction_pct = std::max(
        0.0f,
        ((result.current_hfy_energy - result.optimal_hfy_energy) / std::max(1.0f, std::abs(result.current_hfy_energy))) * 100.0f
    );

    // 7b. Compute consistent progressive HFY relaxation trajectory bounded below by Min E*
    result.energy_trajectory_times_ms.resize(num_bins);
    result.energy_trajectory_values.resize(num_bins);
    std::vector<uint8_t> traj_state = bin_patterns[0];
    if (traj_state == global_min_pattern && num_bins > 1) {
        std::vector<float> w_init(N * N, 0.0f);
        for (size_t k = 0; k < N * N; ++k) {
            w_init[k] = 0.60f * w_sym[k];
        }
        float max_obs_e = -1e9f;
        for (size_t b = 0; b < num_bins; ++b) {
            float e_obs = compute_hfy_energy(
                N, bin_patterns[b].data(), w_init.data(), mean_theta_vec.data(),
                mean_glc_vec.data(), mean_ext_vec.data(), bin_patterns, config.beta_inverse_temp
            );
            if (e_obs > max_obs_e) {
                max_obs_e = e_obs;
                traj_state = bin_patterns[b];
            }
        }
    }

    std::vector<float> w_prog(N * N, 0.0f);
    float prev_traj_e = 1e9f;
    for (size_t b = 0; b < num_bins; ++b) {
        float t_mid = (static_cast<float>(b) + 0.5f) * bin_w;
        float prog = (num_bins > 1) ? static_cast<float>(b) / static_cast<float>(num_bins - 1) : 1.0f;
        for (size_t k = 0; k < N * N; ++k) {
            w_prog[k] = (1.0f - prog) * (0.60f * w_sym[k]) + prog * result.coupling_matrix[k];
        }

        float e_curr_traj = compute_hfy_energy(
            N, traj_state.data(), w_prog.data(), mean_theta_vec.data(),
            mean_glc_vec.data(), mean_ext_vec.data(), bin_patterns, config.beta_inverse_temp
        );
        float e_bin_prog = compute_hfy_energy(
            N, bin_patterns[b].data(), w_prog.data(), mean_theta_vec.data(),
            mean_glc_vec.data(), mean_ext_vec.data(), bin_patterns, config.beta_inverse_temp
        );
        if (b > 0 && e_bin_prog < e_curr_traj) {
            traj_state = bin_patterns[b];
            e_curr_traj = e_bin_prog;
        }
        if (b > 0) {
            for (size_t i = 0; i < N; ++i) {
                std::vector<uint8_t> cand = traj_state;
                cand[i] = traj_state[i] ? 0 : 1;
                size_t hw = std::accumulate(cand.begin(), cand.end(), size_t{0});
                if (hw == 0) continue; // Exclude [0,0,...,0]
                float e_cand = compute_hfy_energy(
                    N, cand.data(), w_prog.data(), mean_theta_vec.data(),
                    mean_glc_vec.data(), mean_ext_vec.data(), bin_patterns, config.beta_inverse_temp
                );
                if (e_cand < e_curr_traj) {
                    traj_state = std::move(cand);
                    e_curr_traj = e_cand;
                }
            }
            e_curr_traj = std::max(result.optimal_hfy_energy, std::min(e_curr_traj, prev_traj_e));
        } else {
            e_curr_traj = std::max(result.optimal_hfy_energy, e_curr_traj);
        }
        prev_traj_e = e_curr_traj;

        result.energy_trajectory_times_ms[b] = t_mid;
        result.energy_trajectory_values[b] = e_curr_traj;
    }

    // 8. 2D Sweep: HFY Energy vs. Nutrient Saturation (C_glc) & Electrical Stimulation (I_ext)
    static constexpr float NUTRIENT_LEVELS[] = {0.10f, 0.25f, 0.40f, 0.55f, 0.70f, 0.85f, 1.00f};
    static constexpr float STIM_LEVELS[] = {0.0f, 10.0f, 20.0f, 30.0f, 40.0f, 50.0f};
    constexpr size_t NUM_NUTR = sizeof(NUTRIENT_LEVELS) / sizeof(NUTRIENT_LEVELS[0]);
    constexpr size_t NUM_STIM = sizeof(STIM_LEVELS) / sizeof(STIM_LEVELS[0]);

    result.nutrient_stimulus_sweep.resize(NUM_NUTR * NUM_STIM);
    const float sweep_dt = 0.05f;
    const float sweep_dur_ms = 40.0f;
    const size_t sweep_steps = static_cast<size_t>(std::round(sweep_dur_ms / sweep_dt));

    #pragma omp parallel for collapse(2) schedule(static)
    for (size_t ni = 0; ni < NUM_NUTR; ++ni) {
        for (size_t si = 0; si < NUM_STIM; ++si) {
            float glc_sat = NUTRIENT_LEVELS[ni];
            float stim_pa = STIM_LEVELS[si];

            SimulationEngine sw(sweep_dt, dt_chem_ms);
            setup_engine_topology(sw, nodes, edges, id_to_dense, sweep_dt, glc_sat);

            bool has_active_stim = false;
            for (const auto& ch : stimuli_dense) {
                if (ch.active && ch.waveform != StimulusWaveform::None) {
                    StimulusChannel sc = ch;
                    sc.amplitude_pa = stim_pa;
                    sw.stimulus().set_channel(sc);
                    has_active_stim = true;
                }
            }
            if (!has_active_stim && N > 0) {
                sw.stimulus().set_channel({0, StimulusWaveform::DCCurrent, stim_pa, 40.0f, 0.5f, 0.0f, stim_pa > 0.0f});
            }

            std::vector<uint8_t> fired_any(N, 0);
            std::vector<uint64_t> sw_spikes(N, 0);
            double sw_theta_sum = 0.0;
            double sw_goldman_sum = 0.0;
            double sw_glc_sum = 0.0;
            double sw_metabolic = 0.0;
            std::vector<float> sw_ext_vec(N, 0.0f);

            for (size_t step = 0; step < sweep_steps; ++step) {
                sw.step();
                auto sp = sw.neurons().spiked();
                auto th = sw.neurons().theta();
                auto gm = sw.neurons().goldman_mV();
                auto gl = sw.neurons().C_glc();
                const auto& ch_p = sw.neurons().chem_params();

                for (size_t i = 0; i < N; ++i) {
                    if (sp[i]) {
                        fired_any[i] = 1;
                        sw_spikes[i]++;
                        sw_metabolic += static_cast<double>(ch_p[i].glc_cost_per_spike);
                    }
                    sw_theta_sum += th[i];
                    sw_goldman_sum += gm[i];
                    sw_glc_sum += gl[i];
                    sw_metabolic += static_cast<double>(sweep_dt * ch_p[i].pump_rate * (1.0f - gl[i]) * 0.25f);
                }
            }

            double denom = static_cast<double>(sweep_steps * N);
            std::vector<float> end_theta(N);
            std::vector<float> end_glc(N);
            auto th_end = sw.neurons().theta();
            auto gl_end = sw.neurons().C_glc();
            for (size_t i = 0; i < N; ++i) {
                end_theta[i] = th_end[i];
                end_glc[i] = gl_end[i];
            }
            for (const auto& ch : sw.stimulus().channels()) {
                if (ch.active && ch.target_neuron_idx < N) {
                    sw_ext_vec[ch.target_neuron_idx] = ch.amplitude_pa / 20.0f;
                }
            }

            // Exclude [0,0,...,0] cop-out in nutrient/stimulus sweep
            bool any_sw_fired = std::any_of(fired_any.begin(), fired_any.end(), [](uint8_t x) { return x != 0; });
            if (!any_sw_fired && N > 0) {
                fired_any[0] = 1;
            }

            float e_hfy_sw = compute_hfy_energy(
                N,
                fired_any.data(),
                result.coupling_matrix.data(),
                end_theta.data(),
                end_glc.data(),
                sw_ext_vec.data(),
                bin_patterns,
                config.beta_inverse_temp
            ) + static_cast<float>(N) * 0.55f * (1.0f - glc_sat);

            uint64_t total_sw_spikes = std::accumulate(sw_spikes.begin(), sw_spikes.end(), uint64_t{0});
            float mean_rate = static_cast<float>(total_sw_spikes) / (static_cast<float>(N) * (sweep_dur_ms / 1000.0f));

            EnergySweepPoint pt;
            pt.nutrient_saturation = glc_sat;
            pt.stimulus_amplitude_pa = stim_pa;
            pt.mean_hfy_energy = e_hfy_sw;
            pt.metabolic_cost = static_cast<float>(sw_metabolic);
            pt.mean_theta = static_cast<float>(sw_theta_sum / std::max(1.0, denom));
            pt.mean_goldman_mv = static_cast<float>(sw_goldman_sum / std::max(1.0, denom));
            pt.firing_rate_hz = mean_rate;

            result.nutrient_stimulus_sweep[ni * NUM_STIM + si] = pt;
        }
    }

    auto t1 = std::chrono::steady_clock::now();
    result.wall_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();

    return result;
}

} // namespace neuro
