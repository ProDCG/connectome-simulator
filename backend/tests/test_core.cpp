#include "neuro/neurons.hpp"
#include "neuro/synapses.hpp"
#include "neuro/stimulus.hpp"
#include "neuro/evaluator.hpp"
#include "neuro/engine.hpp"
#include "neuro/session.hpp"
#include "neuro/hopfield_hfy.hpp"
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

void test_goldman_equation_and_ion_dynamics() {
    std::cout << "[Test] Running test_goldman_equation_and_ion_dynamics..." << std::endl;
    neuro::NeuronPopulation pop;
    neuro::IzhikevichParams izh;
    neuro::LocalChemParams chem;

    size_t idx = pop.add_neuron(neuro::NeuronType::Excitatory, izh, chem, {0, 0, 0});

    // 1. Baseline Goldman resting potential ~ -69.28 mV
    float g0 = pop.goldman_mV()[idx];
    float th0 = pop.theta()[idx];
    assert(std::abs(g0 - (-69.28f)) < 0.2f);
    assert(th0 > 1.2f && th0 < 1.4f);

    // 2. Action potential shifts Na+ in, K+ out, and membrane permeabilities (P_K up, P_Cl down)
    float na_before = pop.Na_in()[idx];
    float k_out_before = pop.K_out()[idx];
    float pk_before = pop.P_K()[idx];
    float pcl_before = pop.P_Cl()[idx];

    pop.on_neuron_spiked(idx);

    assert(pop.Na_in()[idx] > na_before);
    assert(pop.K_out()[idx] > k_out_before);
    assert(pop.P_K()[idx] > pk_before);
    assert(pop.P_Cl()[idx] < pcl_before);

    // Post-spike hyperpolarization raises Hopfield threshold theta_i
    assert(pop.goldman_mV()[idx] < g0);
    assert(pop.theta()[idx] > th0);

    // 3. With ample glucose, Na+/K+-ATPase pump restores gradients toward baseline
    for (int step = 0; step < 80; ++step) {
        pop.integrate_chemical(0.5f);
    }
    assert(std::abs(pop.Na_in()[idx] - chem.na_in_init) < 0.4f);
    assert(std::abs(pop.K_out()[idx] - chem.k_out_init) < 0.4f);
    assert(std::abs(pop.goldman_mV()[idx] - g0) < 1.0f);

    // 4. With depleted nutrients (starving neuron), pump stalls and theta_i stays elevated
    neuro::LocalChemParams starved_chem;
    starved_chem.glc_max = 0.10f;
    starved_chem.glc_crit = 0.20f;
    size_t starved_idx = pop.add_neuron(neuro::NeuronType::Excitatory, izh, starved_chem, {10, 0, 0});
    pop.on_neuron_spiked(starved_idx);
    float na_after_spike = pop.Na_in()[starved_idx];
    for (int step = 0; step < 40; ++step) {
        pop.integrate_chemical(0.5f);
    }
    // Pump stalled: Na_in remains elevated and theta remains significantly higher than well-fed baseline
    assert(pop.Na_in()[starved_idx] > chem.na_in_init + 0.8f);
    assert(pop.Na_in()[starved_idx] <= na_after_spike + 1e-4f);
    assert(pop.theta()[starved_idx] > th0 * 1.2f);
    assert(pop.theta()[starved_idx] > pop.theta()[idx]);

    std::cout << "  -> Goldman E_rest0 = " << g0 << " mV, post-spike theta = "
              << pop.theta()[starved_idx] << " PASSED." << std::endl;
}

void test_end_to_end_synaptic_transmission() {
    std::cout << "[Test] Running test_end_to_end_synaptic_transmission..." << std::endl;
    neuro::SimulationEngine engine(0.05f, 1.0f);

    neuro::IzhikevichParams izh;
    neuro::LocalChemParams chem;
    size_t n0 = engine.neurons().add_neuron(neuro::NeuronType::Excitatory, izh, chem, {0, 0, 0});
    size_t n1 = engine.neurons().add_neuron(neuro::NeuronType::Excitatory, izh, chem, {50, 0, 0});

    engine.synapses().add_synapse(n0, n1, 25.0f, 1.0f, engine.dt());
    engine.synapses().rebuild_index(2);
    engine.ring_buffer().resize(10, 100);

    engine.stimulus().set_channel({n0, neuro::StimulusWaveform::DCCurrent, 30.0f, 0, 0, 0, true});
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

void test_hopfield_hfy_energy_and_hebbian_weights() {
    std::cout << "[Test] Running test_hopfield_hfy_energy_and_hebbian_weights..." << std::endl;
    neuro::Session session(0.05f, 0.5f);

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

    // 1. Verify direct Hopfield energy formula
    uint8_t state_active[2] = {1, 1};
    uint8_t state_silent[2] = {0, 0};
    float coupling[4] = {0.0f, 1.5f, 1.5f, 0.0f};
    float theta[2] = {1.2f, 1.2f};
    float e_active = neuro::HopfieldHFYAnalyzer::compute_hopfield_energy(2, state_active, coupling, theta);
    float e_silent = neuro::HopfieldHFYAnalyzer::compute_hopfield_energy(2, state_silent, coupling, theta);
    // E(1,1) = -0.5 * (1.5 + 1.5) + (1.2 + 1.2) = -1.5 + 2.4 = 0.9
    assert(std::abs(e_active - 0.9f) < 1e-4f);
    assert(std::abs(e_silent - 0.0f) < 1e-4f);

    // 2. Run full HFY analysis on the 2-neuron driven circuit
    neuro::HopfieldConfig cfg;
    cfg.eval_duration_ms = 100.0f;
    cfg.bin_window_ms = 20.0f;
    cfg.beta_inverse_temp = 2.0f;
    cfg.hebbian_blend = 0.5f;
    cfg.learning_rate = 0.35f;
    cfg.apply_optimized_weights = false;

    auto res = session.run_hopfield_analysis(cfg);
    assert(res.node_ids.size() == 2);
    assert(res.hebbian_matrix.size() == 4);
    assert(res.coupling_matrix.size() == 4);
    assert(res.edge_stats.size() == 1);
    assert(res.node_stats.size() == 2);
    assert(!res.attractors.empty());
    bool found_global_min = false;
    for (const auto& attr : res.attractors) {
        bool all_zero = true;
        for (uint8_t bit : attr.pattern) {
            if (bit != 0) all_zero = false;
        }
        assert(!all_zero); // [0,0,...,0] must be excluded
        if (attr.is_global_minimum) {
            found_global_min = true;
            assert(attr.basin_fraction > 0.0f);
        }
    }
    assert(found_global_min);
    assert(!res.energy_trajectory_values.empty());
    assert(res.energy_trajectory_values.back() <= res.energy_trajectory_values.front() + 1e-4f);
    for (float traj_v : res.energy_trajectory_values) {
        assert(traj_v >= res.optimal_hfy_energy - 1e-3f);
    }

    // Co-firing excitatory pair should yield positive Hebbian correlation w_12 > 0
    assert(res.edge_stats[0].hebbian_correlation > 0.0f);
    assert(res.optimal_hfy_energy <= res.current_hfy_energy + 1e-4f);

    // 3. Verify live telemetry includes Goldman potential, theta, and Hopfield energy
    session.push_command(neuro::CmdSimControl{neuro::CmdSimControl::Action::Step, 40, 1.0f});
    auto telemetry = session.step_frame(10);
    assert(telemetry.sampled_goldman_mv.size() == 2);
    assert(telemetry.sampled_theta.size() == 2);
    assert(std::isfinite(telemetry.hopfield_energy));

    std::cout << "  -> HFY E_curr = " << res.current_hfy_energy
              << ", E_opt = " << res.optimal_hfy_energy
              << ", Hebbian w_12 = " << res.edge_stats[0].hebbian_correlation
              << " (" << res.wall_time_ms << " ms) PASSED." << std::endl;
}

void test_nutrient_and_stimulation_energy_relationship() {
    std::cout << "[Test] Running test_nutrient_and_stimulation_energy_relationship..." << std::endl;
    neuro::Session session(0.05f, 0.5f);

    for (uint32_t id = 1; id <= 3; ++id) {
        neuro::NodeDescriptor n;
        n.id = id;
        n.type = neuro::NeuronType::Excitatory;
        n.position = {static_cast<float>(id) * 20.0f - 40.0f, 0.0f, 0.0f};
        session.push_command(neuro::CmdPlaceNeuron{n});
    }

    neuro::EdgeDescriptor e1{1, 1, 2, 24.0f, 0.60f, 0.0f, 0.0f};
    neuro::EdgeDescriptor e2{2, 2, 3, 24.0f, 0.60f, 0.0f, 0.0f};
    session.push_command(neuro::CmdConnectEdge{e1});
    session.push_command(neuro::CmdConnectEdge{e2});

    neuro::CmdSetStimulus stim{1, neuro::StimulusWaveform::DCCurrent, 25.0f, 40.0f, 0.5f, 0.0f, true};
    session.push_command(stim);

    neuro::HopfieldConfig cfg;
    cfg.eval_duration_ms = 90.0f;
    cfg.bin_window_ms = 15.0f;
    cfg.learning_rate = 0.40f;
    cfg.apply_optimized_weights = true;

    auto res = session.run_hopfield_analysis(cfg);
    assert(res.nutrient_stimulus_sweep.size() == 42); // 7 nutrient levels x 6 stimulus amplitudes

    // Verify nutrient deprivation yields higher Goldman threshold theta than full nutrient saturation
    const auto* low_nutr_pt = &res.nutrient_stimulus_sweep[0]; // glc = 0.10, stim = 0
    const auto* high_nutr_pt = &res.nutrient_stimulus_sweep[6 * 6]; // glc = 1.00, stim = 0
    assert(low_nutr_pt->mean_theta > high_nutr_pt->mean_theta);

    // Verify electrical stimulation increases firing rate when nutrients are ample
    const auto* high_nutr_high_stim = &res.nutrient_stimulus_sweep[6 * 6 + 4]; // glc = 1.00, stim = 40 pA
    const auto* low_nutr_high_stim = &res.nutrient_stimulus_sweep[0 * 6 + 4];  // glc = 0.10, stim = 40 pA
    assert(high_nutr_high_stim->firing_rate_hz > high_nutr_pt->firing_rate_hz);
    assert(high_nutr_high_stim->mean_hfy_energy < low_nutr_high_stim->mean_hfy_energy);

    // Verify apply_optimized_weights mutated session edges via command queue
    auto updated_edges = session.get_edges();
    assert(updated_edges.size() == 2);
    assert(std::abs(updated_edges[0].weight - res.edge_stats[0].recommended_weight) < 1e-4f);

    std::cout << "  -> Sweep low-nutr theta = " << low_nutr_pt->mean_theta
              << " vs high-nutr theta = " << high_nutr_pt->mean_theta
              << ", high-stim rate = " << high_nutr_high_stim->firing_rate_hz << " Hz PASSED." << std::endl;
}

void test_axon_distance_and_diameter_biophysics() {
    std::cout << "[Test] Running test_axon_distance_and_diameter_biophysics..." << std::endl;

    neuro::Vec3f p1{0.0f, 0.0f, 0.0f};
    neuro::Vec3f p2{60.0f, 0.0f, 0.0f};
    float dist_um = neuro::biophysics::calculate_axon_distance_um(p1, p2);
    assert(std::abs(dist_um - 300.0f) < 1e-3f);

    float d_thin = 0.36f;
    float d_thick = 1.44f;
    float delay_thin = neuro::biophysics::calculate_axon_delay_ms(dist_um, d_thin);
    float delay_thick = neuro::biophysics::calculate_axon_delay_ms(dist_um, d_thick);

    assert(delay_thin > delay_thick);
    assert(std::abs(delay_thin - (300.0f / 360.0f)) < 1e-3f);
    assert(std::abs(delay_thick - (300.0f / 720.0f)) < 1e-3f);

    float attn_thin = neuro::biophysics::calculate_cable_attenuation(dist_um, d_thin);
    float attn_thick = neuro::biophysics::calculate_cable_attenuation(dist_um, d_thick);
    assert(attn_thin < attn_thick);
    assert(attn_thick > 0.6f && attn_thick <= 1.0f);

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
    e1.delay_ms = 0.0f;
    session.push_command(neuro::CmdConnectEdge{e1});

    const auto& edges = session.get_edges();
    assert(edges.size() == 1);
    assert(std::abs(edges[0].distance_um - 300.0f) < 1e-2f);
    assert(std::abs(edges[0].delay_ms - delay_thick) < 1e-2f);

    std::cout << "  -> Distance: " << edges[0].distance_um << " um, Delay: "
              << edges[0].delay_ms << " ms, Attenuation: " << attn_thick << " PASSED." << std::endl;
}

int main() {
    std::cout << "===========================================\n";
    std::cout << " RUNNING NEURO CIRCUIT STUDIO CORE TESTS\n";
    std::cout << "===========================================\n";

    test_neuron_spiking();
    test_ring_buffer_delay();
    test_chemical_metabolic_exhaustion();
    test_goldman_equation_and_ion_dynamics();
    test_end_to_end_synaptic_transmission();
    test_hopfield_hfy_energy_and_hebbian_weights();
    test_nutrient_and_stimulation_energy_relationship();
    test_axon_distance_and_diameter_biophysics();

    std::cout << "\nALL TESTS PASSED SUCCESSFULLY (100%).\n";
    return 0;
}
