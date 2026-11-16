#include "neuro/monte_carlo.hpp"
#include "neuro/engine.hpp"
#include <random>
#include <cmath>
#include <chrono>
#include <algorithm>
#include <unordered_map>

namespace neuro {

// Helper: Sample from log-normal with target mean and sigma
static float sample_lognormal_mean(std::mt19937& rng, float target_mean, float sigma) {
    if (std::abs(target_mean) < 1e-6f) return 0.0f;
    float sign = (target_mean >= 0.0f) ? 1.0f : -1.0f;
    float abs_mean = std::abs(target_mean);
    float mu = std::log(abs_mean) - 0.5f * sigma * sigma;
    std::lognormal_distribution<float> dist(mu, sigma);
    return sign * dist(rng);
}

uint32_t MonteCarloAnalyzer::calculate_required_simulations(
    size_t num_neurons,
    size_t num_edges,
    float confidence,
    float error_margin
) {
    size_t num_parameters = 3 * num_edges + num_neurons;
    if (num_parameters == 0) return 0;

    float z = 1.96f;
    if (confidence <= 0.91f) {
        z = 1.645f;
    } else if (confidence >= 0.98f) {
        z = 2.576f;
    } else {
        z = 1.96f;
    }

    float err = std::clamp(error_margin, 0.005f, 0.5f);
    float base_n = (z * z * 0.25f) / (err * err);
    uint32_t required = static_cast<uint32_t>(base_n * std::log1p(static_cast<float>(num_parameters)));
    uint32_t min_required = static_cast<uint32_t>(10 * num_parameters);
    return std::max(required, min_required);
}

MonteCarloResult MonteCarloAnalyzer::run(
    const std::vector<NodeDescriptor>& nodes,
    const std::vector<EdgeDescriptor>& edges,
    const std::vector<StimulusChannel>& stimuli_dense,
    const MonteCarloConfig& config,
    float dt_ms,
    float dt_chem_ms
) {
    auto t0 = std::chrono::steady_clock::now();

    MonteCarloResult result;
    size_t N = nodes.size();
    size_t E = edges.size();

    result.recommended_trials = calculate_required_simulations(N, E, config.confidence, config.error_margin);
    uint32_t actual_trials = (config.auto_calibrate || config.num_trials == 0) ? result.recommended_trials : config.num_trials;
    actual_trials = std::max(1u, actual_trials);

    result.num_trials = actual_trials;
    result.trial_duration_ms = config.trial_duration_ms;

    if (N == 0) {
        return result;
    }

    result.node_ids.resize(N);
    std::unordered_map<uint32_t, size_t> id_to_dense;
    for (size_t i = 0; i < N; ++i) {
        result.node_ids[i] = nodes[i].id;
        id_to_dense[nodes[i].id] = i;
    }

    // Precompute biophysical Euclidean distances for each edge
    std::vector<float> edge_distances_um(E, 100.0f);
    for (size_t e = 0; e < E; ++e) {
        auto src_it = id_to_dense.find(edges[e].source_id);
        auto dst_it = id_to_dense.find(edges[e].target_id);
        if (src_it != id_to_dense.end() && dst_it != id_to_dense.end()) {
            const auto& p1 = nodes[src_it->second].position;
            const auto& p2 = nodes[dst_it->second].position;
            edge_distances_um[e] = biophysics::calculate_axon_distance_um(p1, p2);
        }
    }

    // Global accumulators
    std::vector<uint64_t> total_spike_events(N, 0);
    std::vector<uint32_t> trials_fired(N, 0);
    std::vector<uint32_t> trials_starved(N, 0);
    std::vector<double> sum_min_glc(N, 0.0);

    // Pairwise causal count: how many times neuron i spiked and neuron j spiked within [t, t + causal_window_ms]
    std::vector<uint64_t> pair_causal_hits(N * N, 0);
    std::vector<double> pair_latency_sum(N * N, 0.0);

    // Edge parameter accumulators
    std::vector<double> edge_w_sum(E, 0.0);
    std::vector<double> edge_w_sq_sum(E, 0.0);
    std::vector<double> edge_d_sum(E, 0.0);
    std::vector<double> edge_d_sq_sum(E, 0.0);
    std::vector<double> edge_diam_sum(E, 0.0);
    std::vector<double> edge_diam_sq_sum(E, 0.0);

    size_t num_steps = static_cast<size_t>(std::max(1.0f, std::round(config.trial_duration_ms / dt_ms)));

    // Parallelize across Monte Carlo trials using OpenMP
    #pragma omp parallel
    {
        std::vector<uint64_t> local_spike_events(N, 0);
        std::vector<uint32_t> local_trials_fired(N, 0);
        std::vector<uint32_t> local_trials_starved(N, 0);
        std::vector<double> local_min_glc(N, 0.0);
        std::vector<uint64_t> local_pair_hits(N * N, 0);
        std::vector<double> local_pair_lat(N * N, 0.0);

        std::vector<double> local_w_sum(E, 0.0);
        std::vector<double> local_w_sq(E, 0.0);
        std::vector<double> local_d_sum(E, 0.0);
        std::vector<double> local_d_sq(E, 0.0);
        std::vector<double> local_diam_sum(E, 0.0);
        std::vector<double> local_diam_sq(E, 0.0);

        #pragma omp for schedule(static)
        for (uint32_t trial = 0; trial < actual_trials; ++trial) {
            std::mt19937 rng(1337 + trial * 7919);
            std::normal_distribution<float> norm_dist(0.0f, 1.0f);
            std::uniform_real_distribution<float> jitter_dist(
                1.0f - config.chem_jitter,
                1.0f + config.chem_jitter
            );

            SimulationEngine sim(dt_ms, dt_chem_ms);

            // 1. Instantiate neurons with biological & chemical stochastic resampling
            for (size_t i = 0; i < N; ++i) {
                const auto& nd = nodes[i];
                IzhikevichParams izh = nd.izh;
                LocalChemParams chem = nd.chem;

                // Jitter initial membrane voltage and recovery variable
                izh.v_init += norm_dist(rng) * config.v_noise_std;
                izh.a *= std::clamp(1.0f + norm_dist(rng) * 0.08f, 0.5f, 2.0f);
                izh.d *= std::clamp(1.0f + norm_dist(rng) * 0.08f, 0.5f, 2.0f);

                // Resample chemical & metabolic parameters
                chem.tau_clearance_ms = std::max(0.2f, chem.tau_clearance_ms * jitter_dist(rng));
                chem.q_release = std::max(0.05f, chem.q_release * jitter_dist(rng));
                chem.glc_replenish_rate = std::max(0.001f, chem.glc_replenish_rate * jitter_dist(rng));
                chem.glc_cost_per_spike = std::max(0.005f, chem.glc_cost_per_spike * jitter_dist(rng));

                sim.neurons().add_neuron(nd.type, izh, chem, nd.position);
            }

            // 2. Resample synaptic weights (Log-normal Q*P*N) and axon diameters (cable velocity delay)
            size_t max_delay_steps = 1000;
            for (size_t e = 0; e < E; ++e) {
                const auto& ed = edges[e];
                auto src_it = id_to_dense.find(ed.source_id);
                auto dst_it = id_to_dense.find(ed.target_id);
                if (src_it == id_to_dense.end() || dst_it == id_to_dense.end()) continue;

                size_t src_idx = src_it->second;
                size_t dst_idx = dst_it->second;

                // Presynaptic class sign
                float sign = (nodes[src_idx].type == NeuronType::Inhibitory) ? -1.0f : 1.0f;
                float base_abs_w = std::abs(ed.weight);

                // Sample log-normal axon diameter (um)
                float target_diam = ed.diameter_um > 0.0f ? ed.diameter_um : config.diameter_mean_um;
                float diam_um = std::max(0.12f, sample_lognormal_mean(rng, target_diam, config.diameter_sigma));
                float dist_um = edge_distances_um[e];

                // Conduction delay from cable biophysics
                float cable_delay_ms = biophysics::calculate_axon_delay_ms(dist_um, diam_um);
                float sampled_delay_ms = std::max(dt_ms, cable_delay_ms);

                // Cable electrotonic attenuation over distance
                float cable_attenuation = biophysics::calculate_cable_attenuation(dist_um, diam_um);

                // Sample log-normal synaptic weight attenuated by cable length
                float raw_w = std::abs(sample_lognormal_mean(rng, base_abs_w, config.weight_sigma));
                float sampled_w = sign * raw_w * cable_attenuation;

                sim.synapses().add_synapse(
                    static_cast<uint32_t>(src_idx),
                    static_cast<uint32_t>(dst_idx),
                    sampled_w,
                    sampled_delay_ms,
                    dt_ms
                );

                size_t steps_needed = static_cast<size_t>(std::ceil(sampled_delay_ms / dt_ms));
                if (steps_needed > max_delay_steps) max_delay_steps = steps_needed;

                local_w_sum[e] += sampled_w;
                local_w_sq[e] += sampled_w * sampled_w;
                local_d_sum[e] += sampled_delay_ms;
                local_d_sq[e] += sampled_delay_ms * sampled_delay_ms;
                local_diam_sum[e] += diam_um;
                local_diam_sq[e] += diam_um * diam_um;
            }

            sim.synapses().rebuild_index(N);
            sim.ring_buffer().resize(N + 16, std::max<size_t>(2048, max_delay_steps + 128));

            // 3. Configure stimuli with unique per-trial RNG seed for Poisson channels
            for (const auto& ch : stimuli_dense) {
                sim.stimulus().set_channel(ch);
            }

            // Track spike timestamps per neuron in this trial
            std::vector<std::vector<float>> spike_times(N);
            std::vector<float> min_glc(N, 1.0f);
            std::vector<bool> starved(N, false);

            // 4. Execute trial steps
            for (size_t s = 0; s < num_steps; ++s) {
                float t_now = sim.current_time_ms();
                sim.step();

                auto spiked = sim.neurons().spiked();
                auto glc = sim.neurons().C_glc();
                auto gate = sim.neurons().metabolic_gate();

                for (size_t i = 0; i < N; ++i) {
                    if (spiked[i]) {
                        spike_times[i].push_back(t_now);
                    }
                    if (glc[i] < min_glc[i]) {
                        min_glc[i] = glc[i];
                    }
                    if (gate[i] < 0.5f) {
                        starved[i] = true;
                    }
                }
            }

            // 5. Evaluate Markov causal transitions for this trial
            for (size_t i = 0; i < N; ++i) {
                size_t count_i = spike_times[i].size();
                local_spike_events[i] += count_i;
                if (count_i > 0) local_trials_fired[i]++;
                if (starved[i]) local_trials_starved[i]++;
                local_min_glc[i] += min_glc[i];

                if (count_i == 0) continue;

                for (size_t j = 0; j < N; ++j) {
                    if (i == j || spike_times[j].empty()) continue;

                    // For each spike of neuron i, check if neuron j spiked in (t_i, t_i + causal_window_ms]
                    const auto& times_j = spike_times[j];
                    for (float t_i : spike_times[i]) {
                        auto it = std::upper_bound(times_j.begin(), times_j.end(), t_i);
                        if (it != times_j.end() && (*it - t_i) <= config.causal_window_ms) {
                            local_pair_hits[i * N + j]++;
                            local_pair_lat[i * N + j] += (*it - t_i);
                        }
                    }
                }
            }
        }

        // Reduce thread-local counters into global accumulators
        #pragma omp critical
        {
            for (size_t i = 0; i < N; ++i) {
                total_spike_events[i] += local_spike_events[i];
                trials_fired[i] += local_trials_fired[i];
                trials_starved[i] += local_trials_starved[i];
                sum_min_glc[i] += local_min_glc[i];
            }
            for (size_t k = 0; k < N * N; ++k) {
                pair_causal_hits[k] += local_pair_hits[k];
                pair_latency_sum[k] += local_pair_lat[k];
            }
            for (size_t e = 0; e < E; ++e) {
                edge_w_sum[e] += local_w_sum[e];
                edge_w_sq_sum[e] += local_w_sq[e];
                edge_d_sum[e] += local_d_sum[e];
                edge_d_sq_sum[e] += local_d_sq[e];
                edge_diam_sum[e] += local_diam_sum[e];
                edge_diam_sq_sum[e] += local_diam_sq[e];
            }
        }
    }

    // Finalize transition matrix & statistics
    result.transition_matrix.resize(N * N, 0.0f);
    for (size_t i = 0; i < N; ++i) {
        uint64_t denom = total_spike_events[i];
        for (size_t j = 0; j < N; ++j) {
            if (denom > 0) {
                result.transition_matrix[i * N + j] = static_cast<float>(
                    static_cast<double>(pair_causal_hits[i * N + j]) / static_cast<double>(denom)
                );
            }
        }
    }

    result.node_stats.resize(N);
    float duration_sec = config.trial_duration_ms / 1000.0f;
    for (size_t i = 0; i < N; ++i) {
        NodeMarkovStats ns;
        ns.node_id = nodes[i].id;
        ns.firing_probability = static_cast<float>(trials_fired[i]) / static_cast<float>(actual_trials);
        double mean_spikes = static_cast<double>(total_spike_events[i]) / static_cast<double>(actual_trials);
        ns.mean_firing_rate_hz = static_cast<float>(mean_spikes / duration_sec);
        ns.mean_glucose_min = static_cast<float>(sum_min_glc[i] / static_cast<double>(actual_trials));
        ns.starvation_probability = static_cast<float>(trials_starved[i]) / static_cast<float>(actual_trials);
        result.node_stats[i] = ns;
    }

    result.edge_stats.resize(E);
    double inv_trials = 1.0 / static_cast<double>(actual_trials);
    for (size_t e = 0; e < E; ++e) {
        EdgeMarkovStats es;
        es.edge_id = edges[e].id;
        es.source_id = edges[e].source_id;
        es.target_id = edges[e].target_id;
        es.distance_um = edge_distances_um[e];

        auto src_it = id_to_dense.find(es.source_id);
        auto dst_it = id_to_dense.find(es.target_id);
        if (src_it != id_to_dense.end() && dst_it != id_to_dense.end()) {
            size_t i = src_it->second;
            size_t j = dst_it->second;
            es.transition_probability = result.transition_matrix[i * N + j];
            uint64_t hits = pair_causal_hits[i * N + j];
            if (hits > 0) {
                es.mean_latency_ms = static_cast<float>(pair_latency_sum[i * N + j] / static_cast<double>(hits));
            }
        }

        double mean_w = edge_w_sum[e] * inv_trials;
        double var_w = std::max(0.0, (edge_w_sq_sum[e] * inv_trials) - (mean_w * mean_w));
        es.mean_sampled_weight = static_cast<float>(mean_w);
        es.std_sampled_weight = static_cast<float>(std::sqrt(var_w));

        double mean_d = edge_d_sum[e] * inv_trials;
        double var_d = std::max(0.0, (edge_d_sq_sum[e] * inv_trials) - (mean_d * mean_d));
        es.mean_sampled_delay_ms = static_cast<float>(mean_d);
        es.std_sampled_delay_ms = static_cast<float>(std::sqrt(var_d));

        double mean_diam = edge_diam_sum[e] * inv_trials;
        double var_diam = std::max(0.0, (edge_diam_sq_sum[e] * inv_trials) - (mean_diam * mean_diam));
        es.mean_sampled_diameter_um = static_cast<float>(mean_diam);
        es.std_sampled_diameter_um = static_cast<float>(std::sqrt(var_diam));

        result.edge_stats[e] = es;
    }

    auto t1 = std::chrono::steady_clock::now();
    result.wall_time_ms = std::chrono::duration<double, std::milli>(t1 - t0).count();

    return result;
}

} // namespace neuro
