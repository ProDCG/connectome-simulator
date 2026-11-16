#include "neuro/schema.hpp"
#include <nlohmann/json.hpp>
#include <sstream>

namespace neuro {

using json = nlohmann::json;

static std::string neuron_type_to_str(NeuronType t) {
    switch (t) {
        case NeuronType::Excitatory: return "Excitatory";
        case NeuronType::Inhibitory: return "Inhibitory";
        case NeuronType::Pacemaker: return "Pacemaker";
    }
    return "Excitatory";
}

static NeuronType str_to_neuron_type(const std::string& s) {
    if (s == "Inhibitory") return NeuronType::Inhibitory;
    if (s == "Pacemaker") return NeuronType::Pacemaker;
    return NeuronType::Excitatory;
}

std::string CircuitSerializer::export_json(const Session& session, const std::string& circuit_name) {
    json root;
    root["version"] = "1.0.0";
    root["name"] = circuit_name;

    json nodes_arr = json::array();
    for (const auto& n : session.get_nodes()) {
        json jn;
        jn["id"] = n.id;
        jn["type"] = neuron_type_to_str(n.type);
        jn["position"] = {n.position.x, n.position.y, n.position.z};
        jn["izhikevich"] = {
            {"a", n.izh.a},
            {"b", n.izh.b},
            {"c", n.izh.c},
            {"d", n.izh.d},
            {"v_init", n.izh.v_init},
            {"u_init", n.izh.u_init}
        };
        jn["chemical"] = {
            {"tau_clearance_ms", n.chem.tau_clearance_ms},
            {"q_release", n.chem.q_release},
            {"kd_saturation", n.chem.kd_saturation},
            {"hill_coeff", n.chem.hill_coeff},
            {"glc_max", n.chem.glc_max},
            {"glc_replenish_rate", n.chem.glc_replenish_rate},
            {"glc_cost_per_spike", n.chem.glc_cost_per_spike},
            {"glc_crit", n.chem.glc_crit},
            {"k_in_init", n.chem.k_in_init},
            {"k_out_init", n.chem.k_out_init},
            {"na_in_init", n.chem.na_in_init},
            {"na_out_init", n.chem.na_out_init},
            {"cl_in_init", n.chem.cl_in_init},
            {"cl_out_init", n.chem.cl_out_init},
            {"p_k_base", n.chem.p_k_base},
            {"p_na_base", n.chem.p_na_base},
            {"p_cl_base", n.chem.p_cl_base},
            {"delta_na_spike", n.chem.delta_na_spike},
            {"delta_k_spike", n.chem.delta_k_spike},
            {"delta_cl_spike", n.chem.delta_cl_spike},
            {"pump_rate", n.chem.pump_rate}
        };
        nodes_arr.push_back(jn);
    }
    root["nodes"] = nodes_arr;

    json edges_arr = json::array();
    for (const auto& e : session.get_edges()) {
        json je;
        je["id"] = e.id;
        je["source"] = e.source_id;
        je["target"] = e.target_id;
        je["weight"] = e.weight;
        je["delay_ms"] = e.delay_ms;
        je["diameter_um"] = e.diameter_um;
        je["distance_um"] = e.distance_um;
        edges_arr.push_back(je);
    }
    root["edges"] = edges_arr;

    return root.dump(2);
}

bool CircuitSerializer::import_json(Session& session, const std::string& json_str, std::string& out_error) {
    try {
        json root = json::parse(json_str);

        // Clear existing circuit
        session.push_command(CmdSimControl{CmdSimControl::Action::ClearAll});

        if (root.contains("nodes") && root["nodes"].is_array()) {
            for (const auto& jn : root["nodes"]) {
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
                    const auto& jc = jn["chemical"];
                    n.chem.tau_clearance_ms = jc.value("tau_clearance_ms", 3.0f);
                    n.chem.q_release = jc.value("q_release", 1.0f);
                    n.chem.kd_saturation = jc.value("kd_saturation", 2.0f);
                    n.chem.hill_coeff = jc.value("hill_coeff", 2.0f);
                    n.chem.glc_max = jc.value("glc_max", 1.0f);
                    n.chem.glc_replenish_rate = jc.value("glc_replenish_rate", 0.05f);
                    n.chem.glc_cost_per_spike = jc.value("glc_cost_per_spike", 0.06f);
                    n.chem.glc_crit = jc.value("glc_crit", 0.15f);
                    n.chem.k_in_init = jc.value("k_in_init", 140.0f);
                    n.chem.k_out_init = jc.value("k_out_init", 4.0f);
                    n.chem.na_in_init = jc.value("na_in_init", 12.0f);
                    n.chem.na_out_init = jc.value("na_out_init", 145.0f);
                    n.chem.cl_in_init = jc.value("cl_in_init", 4.0f);
                    n.chem.cl_out_init = jc.value("cl_out_init", 110.0f);
                    n.chem.p_k_base = jc.value("p_k_base", 1.00f);
                    n.chem.p_na_base = jc.value("p_na_base", 0.05f);
                    n.chem.p_cl_base = jc.value("p_cl_base", 0.10f);
                    n.chem.delta_na_spike = jc.value("delta_na_spike", 1.2f);
                    n.chem.delta_k_spike = jc.value("delta_k_spike", 1.2f);
                    n.chem.delta_cl_spike = jc.value("delta_cl_spike", 0.2f);
                    n.chem.pump_rate = jc.value("pump_rate", 0.08f);
                }

                session.push_command(CmdPlaceNeuron{n});
            }
        }

        if (root.contains("edges") && root["edges"].is_array()) {
            for (const auto& je : root["edges"]) {
                EdgeDescriptor e;
                e.id = je.value("id", 0);
                e.source_id = je.value("source", 0);
                e.target_id = je.value("target", 0);
                e.weight = je.value("weight", 1.0f);
                e.delay_ms = je.value("delay_ms", 1.0f);
                e.diameter_um = je.value("diameter_um", 0.60f);
                e.distance_um = je.value("distance_um", 0.0f);
                session.push_command(CmdConnectEdge{e});
            }
        }

        return true;
    } catch (const std::exception& e) {
        out_error = e.what();
        return false;
    }
}

} // namespace neuro
