#include "neuro/session.hpp"
#include "neuro/ws_server.hpp"
#include <iostream>
#include <csignal>
#include <atomic>
#include <thread>
#include <chrono>

static std::atomic<bool> g_shutdown{false};

void signal_handler(int) {
    g_shutdown.store(true);
}

int main(int argc, char* argv[]) {
    int port = 8080;
    for (int i = 1; i < argc; ++i) {
        std::string arg = argv[i];
        if (arg == "--port" && i + 1 < argc) {
            port = std::stoi(argv[++i]);
        }
    }

    std::signal(SIGINT, signal_handler);
    std::signal(SIGTERM, signal_handler);

    std::cout << "========================================================\n";
    std::cout << "   NEURO CIRCUIT STUDIO - C++20 SIMULATION DAEMON\n";
    std::cout << "========================================================\n";
    std::cout << "  Core:           Izhikevich + Goldman GHK + Hopfield/HFY\n";
    std::cout << "  Axons:          Biophysical Cable Delay & Attenuation\n";
    std::cout << "  Sampling Rate:  100 kHz (dt = 0.01 ms)\n";
    std::cout << "  WebSocket Port: " << port << "\n";
    std::cout << "========================================================\n";

    neuro::Session session(0.01f, 0.5f);

    // Seed default 4-neuron Cortical Relay & Feedforward Inhibition Gate demo:
    // #1 Sensory Input (Exc) -> #2 Relay Hub (Exc) -> #4 Readout Output (Exc)
    // #2 -> #3 GABAergic Gate (Inh) -| #4 Readout Output, plus #1 -> #4 direct coincidence drive
    {
        neuro::NodeDescriptor n1;
        n1.id = 1;
        n1.type = neuro::NeuronType::Excitatory;
        n1.position = {-42.0f, 0.0f, 0.0f};
        session.push_command(neuro::CmdPlaceNeuron{n1});

        neuro::NodeDescriptor n2;
        n2.id = 2;
        n2.type = neuro::NeuronType::Excitatory;
        n2.position = {0.0f, 0.0f, -22.0f};
        session.push_command(neuro::CmdPlaceNeuron{n2});

        neuro::NodeDescriptor n3;
        n3.id = 3;
        n3.type = neuro::NeuronType::Inhibitory;
        n3.position = {0.0f, 0.0f, 22.0f};
        session.push_command(neuro::CmdPlaceNeuron{n3});

        neuro::NodeDescriptor n4;
        n4.id = 4;
        n4.type = neuro::NeuronType::Excitatory;
        n4.position = {42.0f, 0.0f, 0.0f};
        session.push_command(neuro::CmdPlaceNeuron{n4});

        neuro::EdgeDescriptor e1{1, 1, 2, 30.0f, 0.70f, 0.0f, 0.65f};
        neuro::EdgeDescriptor e2{2, 2, 4, 30.0f, 0.70f, 0.0f, 0.65f};
        neuro::EdgeDescriptor e3{3, 2, 3, 28.0f, 0.65f, 0.0f, 0.75f};
        neuro::EdgeDescriptor e4{4, 3, 4, 22.0f, 0.60f, 0.0f, 1.40f};
        neuro::EdgeDescriptor e5{5, 1, 4, 22.0f, 0.60f, 0.0f, 1.15f};
        session.push_command(neuro::CmdConnectEdge{e1});
        session.push_command(neuro::CmdConnectEdge{e2});
        session.push_command(neuro::CmdConnectEdge{e3});
        session.push_command(neuro::CmdConnectEdge{e4});
        session.push_command(neuro::CmdConnectEdge{e5});

        // Set default stimulus on Neuron 1
        neuro::CmdSetStimulus stim;
        stim.target_neuron_id = 1;
        stim.waveform = neuro::StimulusWaveform::PulseTrain;
        stim.amplitude_pa = 28.0f;
        stim.frequency_hz = 45.0f;
        stim.duty_cycle = 0.55f;
        stim.phase_deg = 0.0f;
        stim.active = true;
        session.push_command(stim);

        // Set output evaluation rule on Neuron 4
        neuro::CmdSetOutputRule out;
        out.target_neuron_id = 4;
        out.mode = neuro::OutputDecodeMode::SpikeCount;
        out.window_ms = 50.0f;
        out.threshold = 2.0f;
        session.push_command(out);
    }

    neuro::SimWebSocketServer server(session, port);
    if (!server.start()) {
        std::cerr << "Failed to start WebSocket server on port " << port << std::endl;
        return 1;
    }

    std::cout << "[Daemon] Simulation ready. Waiting for frontend connection..." << std::endl;

    while (!g_shutdown.load()) {
        std::this_thread::sleep_for(std::chrono::milliseconds(100));
    }

    std::cout << "\n[Daemon] Shutting down gracefully..." << std::endl;
    server.stop();
    std::cout << "[Daemon] Stopped." << std::endl;

    return 0;
}
