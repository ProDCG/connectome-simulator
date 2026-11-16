#include "neuro/neurons.hpp"
#include "neuro/synapses.hpp"
#include "neuro/stimulus.hpp"
#include "neuro/evaluator.hpp"
#include "neuro/engine.hpp"
#include "neuro/session.hpp"
#include "neuro/monte_carlo.hpp"
#include <iostream>
#include <cassert>
#include <cmath>

void test_neuron_spiking() {
    std::cout << "[Test] Running test_neuron_spiking..." << std::endl;
    neuro::NeuronPopulation pop;
    neuro::IzhikevichParams izh;
    izh.a = 0.02f;
    izh.b = 0.20f;
    izh.c = -65.0f;
    izh.d = 8.0f;
    izh.v_init = -65.0f;
    izh.u_init = -13.0f;

    neuro::LocalChemParams chem;
    size_t idx = pop.add_neuron(neuro::NeuronType::Excitatory, izh, chem, {0, 0, 0});
    assert(idx == 0);
    assert(pop.size() == 1);

    // Apply strong current to force a spike
    pop.I_ext()[0] = 25.0f;

    bool did_spike = false;
    float dt = 0.05f;
    for (int step = 0; step < 2000; ++step) {
        pop.I_ext()[0] = 25.0f;
        pop.integrate_electrical(dt);
        if (pop.spiked()[0]) {
            did_spike = true;
            assert(pop.v()[0] == izh.c); // Check voltage reset
            break;
        }
    }
    assert(did_spike);
    std::cout << "  -> Spiking test PASSED." << std::endl;
}

void test_ring_buffer_delay() {
    std::cout << "[Test] Running test_ring_buffer_delay..." << std::endl;
    neuro::DelayRingBuffer ring(10, 50);

    // Schedule a spike to arrive at step 5
    ring.push(2, 5, 12.5f);

    std::vector<float> I_syn(10, 0.0f);

    // Steps 0, 1, 2, 3, 4 should have 0 current
    for (int s = 0; s < 5; ++s) {
        std::fill(I_syn.begin(), I_syn.end(), 0.0f);
        ring.read_and_clear(I_syn);
        assert(I_syn[2] == 0.0f);
    }

    // Step 5 should receive 12.5f
    std::fill(I_syn.begin(), I_syn.end(), 0.0f);
    ring.read_and_clear(I_syn);
    assert(std::abs(I_syn[2] - 12.5f) < 1e-5f);

    // Step 6 should be back to 0
    std::fill(I_syn.begin(), I_syn.end(), 0.0f);
    ring.read_and_clear(I_syn);
    assert(I_syn[2] == 0.0f);

    std::cout << "  -> Ring buffer delay test PASSED." << std::endl;
}

void test_chemical_metabolic_exhaustion() {
    std::cout << "[Test] Running test_chemical_metabolic_exhaustion..." << std::endl;
    neuro::NeuronPopulation pop;
    neuro::IzhikevichParams izh;
    neuro::LocalChemParams chem;
    chem.glc_max = 1.0f;
    chem.glc_cost_per_spike = 0.3f; // Heavy cost
    chem.glc_replenish_rate = 0.01f; // Slow recovery
    chem.glc_crit = 0.2f;

    size_t idx = pop.add_neuron(neuro::NeuronType::Excitatory, izh, chem, {0, 0, 0});
    assert(pop.C_glc()[idx] == 1.0f);
    assert(pop.metabolic_gate()[idx] > 0.99f);

    // Fire 3 spikes in rapid succession
    pop.on_neuron_spiked(idx);
    pop.on_neuron_spiked(idx);
    pop.on_neuron_spiked(idx);

    // Glucose should drop to 1.0 - 0.9 = 0.1 (below critical 0.2)
    assert(pop.C_glc()[idx] < 0.15f);

    // Chemical step to update metabolic gate
    pop.integrate_chemical(1.0f);

    // Metabolic gate should now be severely attenuated (< 0.2)
    assert(pop.metabolic_gate()[idx] < 0.2f);
    std::cout << "  -> Metabolic exhaustion test PASSED." << std::endl;
}

void test_end_to_end_synaptic_transmission() {
    std::cout << "[Test] Running test_end_to_end_synaptic_transmission..." << std::endl;
    neuro::SimulationEngine engine(0.05f, 1.0f);

    // Neuron 0: Presynaptic
    // Neuron 1: Postsynaptic
    neuro::IzhikevichParams izh;
    neuro::LocalChemParams chem;
    size_t n0 = engine.neurons().add_neuron(neuro::NeuronType::Excitatory, izh, chem, {0, 0, 0});
    size_t n1 = engine.neurons().add_neuron(neuro::NeuronType::Excitatory, izh, chem, {50, 0, 0});

    // Wire Neuron 0 -> Neuron 1 (Weight: 20.0, Delay: 1.0 ms = 20 steps)
    engine.synapses().add_synapse(n0, n1, 25.0f, 1.0f, engine.dt());
    engine.synapses().rebuild_index(2);
    engine.ring_buffer().resize(10, 100);

    // Apply stimulus to Neuron 0 only
    engine.stimulus().set_channel({n0, neuro::StimulusWaveform::DCCurrent, 30.0f, 0, 0, 0, true});

    // Configure evaluator on Neuron 1
    engine.evaluator().set_channel({n1, neuro::OutputDecodeMode::SpikeCount, 100.0f, 1.0f});

    bool n1_spiked = false;
    for (int step = 0; step < 2000; ++step) {
        engine.step();
        if (engine.neurons().spiked()[n1]) {
            n1_spiked = true;
            break;
        }
    }

    assert(n1_spiked);
    auto decisions = engine.evaluator().evaluate(engine.current_time_ms());
    assert(!decisions.empty());
    assert(decisions[0].boolean_decision == true);

    std::cout << "  -> End-to-end synaptic transmission test PASSED." << std::endl;
}

void test_monte_carlo_markov_chain() {
    std::cout << "[Test] Running test_monte_carlo_markov_chain..." << std::endl;
    neuro::Session session(0.05f, 1.0f);

    neuro::NodeDescriptor n1;
    n1.id = 1;
    n1.type = neuro::NeuronType::Excitatory;
    n1.position = {-20.0f, 0.0f, 0.0f};
    session.push_command(neuro::CmdPlaceNeuron{n1});

    neuro::NodeDescriptor n2;
    n2.id = 2;
    n2.type = neuro::NeuronType::Excitatory;
    n2.position = {20.0f, 0.0f, 0.0f};
    session.push_command(neuro::CmdPlaceNeuron{n2});

    neuro::EdgeDescriptor e1;
    e1.id = 1;
    e1.source_id = 1;
    e1.target_id = 2;
    e1.weight = 35.0f;
    e1.delay_ms = 1.5f;
    session.push_command(neuro::CmdConnectEdge{e1});

    neuro::CmdSetStimulus stim;
    stim.target_neuron_id = 1;
    stim.waveform = neuro::StimulusWaveform::PulseTrain;
    stim.amplitude_pa = 30.0f;
    stim.frequency_hz = 50.0f;
    stim.duty_cycle = 0.5f;
    stim.phase_deg = 0.0f;
    stim.active = true;
    session.push_command(stim);

    neuro::MonteCarloConfig cfg;
    cfg.num_trials = 50;
    cfg.trial_duration_ms = 60.0f;
    cfg.causal_window_ms = 12.0f;
    cfg.weight_sigma = 0.35f;
    cfg.diameter_mean_um = 0.60f;
    cfg.diameter_sigma = 0.20f;

    auto res = session.run_monte_carlo(cfg);
    assert(res.num_trials == 50);
    assert(res.node_ids.size() == 2);
    assert(res.transition_matrix.size() == 4);
    assert(res.edge_stats.size() == 1);

    // P(Neuron 2 fires | Neuron 1 fires) should be high (> 0.3)
    float p_1_to_2 = res.transition_matrix[0 * 2 + 1];
    assert(p_1_to_2 > 0.3f);
    assert(res.edge_stats[0].mean_sampled_weight > 10.0f);
    std::cout << "  -> Markov transition P(1->2) = " << p_1_to_2
              << " (" << res.wall_time_ms << " ms for 50 trials) PASSED." << std::endl;
}

void test_axon_distance_and_diameter_biophysics() {
    std::cout << "[Test] Running test_axon_distance_and_diameter_biophysics..." << std::endl;

    // 1. Physical 3D Distance: 60 units in X @ 5.0 um/unit = 300 um
    neuro::Vec3f p1{0.0f, 0.0f, 0.0f};
    neuro::Vec3f p2{60.0f, 0.0f, 0.0f};
    float dist_um = neuro::biophysics::calculate_axon_distance_um(p1, p2);
    assert(std::abs(dist_um - 300.0f) < 1e-3f);

    // 2. Conduction Velocity and Delay vs Axon Diameter
    // Velocity v = 0.6 * sqrt(d) mm/ms = 600 * sqrt(d) um/ms
    float d_thin = 0.36f; // sqrt(0.36) = 0.6 -> v = 360 um/ms
    float d_thick = 1.44f; // sqrt(1.44) = 1.2 -> v = 720 um/ms
    float delay_thin = neuro::biophysics::calculate_axon_delay_ms(dist_um, d_thin);
    float delay_thick = neuro::biophysics::calculate_axon_delay_ms(dist_um, d_thick);

    assert(delay_thin > delay_thick); // Thinner axon must take longer
    assert(std::abs(delay_thin - (300.0f / 360.0f)) < 1e-3f);
    assert(std::abs(delay_thick - (300.0f / 720.0f)) < 1e-3f);

    // 3. Electrotonic Cable Attenuation: exp(-L / lambda(d))
    float attn_thin = neuro::biophysics::calculate_cable_attenuation(dist_um, d_thin);
    float attn_thick = neuro::biophysics::calculate_cable_attenuation(dist_um, d_thick);
    assert(attn_thin < attn_thick); // Thicker axon has longer space constant, thus preserves more signal
    assert(attn_thick > 0.6f && attn_thick <= 1.0f);

    // 4. Statistical sample size auto-calibration
    uint32_t req_sims = neuro::MonteCarloAnalyzer::calculate_required_simulations(2, 1, 0.95f, 0.05f);
    assert(req_sims >= 50); // High confidence requirement

    // 5. Test high-frequency simulation sampling rate (100 kHz, dt = 0.01 ms)
    neuro::Session session(0.01f, 0.5f);
    assert(session.dt_ms() == 0.01f);

    neuro::NodeDescriptor n1;
    n1.id = 1;
    n1.type = neuro::NeuronType::Excitatory;
    n1.position = p1;

    neuro::NodeDescriptor n2;
    n2.id = 2;
    n2.type = neuro::NeuronType::Excitatory;
    n2.position = p2;

    session.push_command(neuro::CmdPlaceNeuron{n1});
    session.push_command(neuro::CmdPlaceNeuron{n2});

    neuro::EdgeDescriptor e1;
    e1.id = 1;
    e1.source_id = 1;
    e1.target_id = 2;
    e1.weight = 40.0f;
    e1.diameter_um = d_thick;
    e1.delay_ms = 0.0f; // Auto-compute from distance and diameter
    session.push_command(neuro::CmdConnectEdge{e1});

    // Verify Session automatically calculates edge distance and biophysical delay
    const auto& edges = session.get_edges();
    assert(edges.size() == 1);
    assert(std::abs(edges[0].distance_um - 300.0f) < 1e-2f);
    assert(std::abs(edges[0].delay_ms - delay_thick) < 1e-2f);

    std::cout << "  -> Distance: " << edges[0].distance_um << " um, Delay: "
              << edges[0].delay_ms << " ms, Attenuation: " << attn_thick
              << ", Required Sims: " << req_sims << " PASSED." << std::endl;
}

int main() {
    std::cout << "===========================================\n";
    std::cout << " RUNNING NEURO CIRCUIT STUDIO CORE TESTS\n";
    std::cout << "===========================================\n";

    test_neuron_spiking();
    test_ring_buffer_delay();
    test_chemical_metabolic_exhaustion();
    test_end_to_end_synaptic_transmission();
    test_monte_carlo_markov_chain();
    test_axon_distance_and_diameter_biophysics();

    std::cout << "\nALL TESTS PASSED SUCCESSFULLY (100%).\n";
    return 0;
}
