import React from 'react';
import { useCircuitStore, computeAxonBiophysics } from '../store/circuitStore';
import { computeGoldmanPotentialMv, computeHopfieldTheta } from '../utils/hopfieldSolver';
import { NeuronType } from '../types/circuit';
import { Sliders, Trash2, Zap, FlaskConical, BatteryMedium, Compass, Gauge, Activity } from 'lucide-react';

export const InspectorPanel: React.FC = () => {
  const {
    nodes,
    edges,
    selectedNodeId,
    selectedEdgeId,
    updateNode,
    removeNode,
    updateEdge,
    removeEdge,
    latestTelemetry,
  } = useCircuitStore();

  const selectedNode = nodes.find(n => n.id === selectedNodeId);
  const selectedEdge = edges.find(e => e.id === selectedEdgeId);

  // Find telemetry index for selected node
  const nodeIndex = selectedNode ? nodes.findIndex(n => n.id === selectedNode.id) : -1;
  const currentVoltage = (nodeIndex >= 0 && latestTelemetry?.voltages?.[nodeIndex] !== undefined)
    ? latestTelemetry.voltages[nodeIndex]
    : selectedNode?.izhikevich.c ?? -65.0;

  const currentTransmitter = (nodeIndex >= 0 && latestTelemetry?.transmitters?.[nodeIndex] !== undefined)
    ? latestTelemetry.transmitters[nodeIndex]
    : 0.0;

  const currentGlucose = (nodeIndex >= 0 && latestTelemetry?.glucose?.[nodeIndex] !== undefined)
    ? latestTelemetry.glucose[nodeIndex]
    : selectedNode?.chemical.glc_max ?? 1.0;

  const fallbackGoldman = selectedNode
    ? computeGoldmanPotentialMv(
        selectedNode.chemical.p_k_base,
        selectedNode.chemical.p_na_base,
        selectedNode.chemical.p_cl_base,
        selectedNode.chemical.k_in_init,
        selectedNode.chemical.k_out_init,
        selectedNode.chemical.na_in_init,
        selectedNode.chemical.na_out_init,
        selectedNode.chemical.cl_in_init,
        selectedNode.chemical.cl_out_init
      )
    : -69.28;

  const currentGoldman = (nodeIndex >= 0 && latestTelemetry?.goldman_mv?.[nodeIndex] !== undefined)
    ? latestTelemetry.goldman_mv[nodeIndex]
    : fallbackGoldman;

  const currentTheta = (nodeIndex >= 0 && latestTelemetry?.theta?.[nodeIndex] !== undefined)
    ? latestTelemetry.theta[nodeIndex]
    : computeHopfieldTheta(currentGoldman, currentGlucose);

  const currentNaIn = (nodeIndex >= 0 && latestTelemetry?.na_in?.[nodeIndex] !== undefined)
    ? latestTelemetry.na_in[nodeIndex]
    : selectedNode?.chemical.na_in_init ?? 12.0;

  const currentKOut = (nodeIndex >= 0 && latestTelemetry?.k_out?.[nodeIndex] !== undefined)
    ? latestTelemetry.k_out[nodeIndex]
    : selectedNode?.chemical.k_out_init ?? 4.0;

  const currentPK = (nodeIndex >= 0 && latestTelemetry?.p_k?.[nodeIndex] !== undefined)
    ? latestTelemetry.p_k[nodeIndex]
    : selectedNode?.chemical.p_k_base ?? 1.0;

  const currentPNa = (nodeIndex >= 0 && latestTelemetry?.p_na?.[nodeIndex] !== undefined)
    ? latestTelemetry.p_na[nodeIndex]
    : selectedNode?.chemical.p_na_base ?? 0.05;

  const currentPCl = (nodeIndex >= 0 && latestTelemetry?.p_cl?.[nodeIndex] !== undefined)
    ? latestTelemetry.p_cl[nodeIndex]
    : selectedNode?.chemical.p_cl_base ?? 0.10;

  if (!selectedNode && !selectedEdge) {
    return (
      <div className="w-full bg-[#111620] p-6 flex flex-col items-center justify-center text-center text-slate-500 select-none">
        <Sliders className="w-8 h-8 mb-2 opacity-40" />
        <p className="text-xs">Select a neuron or axon to inspect and tune its biophysical and chemical properties.</p>
      </div>
    );
  }

  return (
    <div className="w-full bg-[#111620] flex flex-col h-full overflow-y-auto select-none">
      {/* Header */}
      <div className="p-3.5 border-b border-[#212836] flex items-center justify-between bg-[#161b22]/60">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-cyan-400" />
          <h2 className="text-xs font-bold text-slate-200 tracking-wide uppercase">
            {selectedNode ? `Neuron #${selectedNode.id}` : `Axon Synapse #${selectedEdge?.id}`}
          </h2>
        </div>
        <button
          onClick={() => {
            if (selectedNode) removeNode(selectedNode.id);
            if (selectedEdge) removeEdge(selectedEdge.id);
          }}
          className="p-1 text-rose-400 hover:text-rose-300 hover:bg-rose-950/40 rounded transition-colors"
          title="Delete selected element"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* NEURON INSPECTOR */}
      {selectedNode && (
        <div className="p-3.5 space-y-4 text-xs">
          {/* Neuron Type Selector */}
          <div>
            <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block mb-1.5">
              Neuron Class
            </label>
            <div className="grid grid-cols-3 gap-1 bg-[#0b0e14] p-1 rounded-lg border border-[#212836]">
              {(['Excitatory', 'Inhibitory', 'Pacemaker'] as NeuronType[]).map((t) => (
                <button
                  key={t}
                  onClick={() => updateNode(selectedNode.id, { type: t })}
                  className={`py-1 rounded text-[11px] font-medium transition-all ${
                    selectedNode.type === t
                      ? (t === 'Excitatory' ? 'bg-blue-600 text-white' : t === 'Inhibitory' ? 'bg-rose-600 text-white' : 'bg-purple-600 text-white')
                      : 'text-slate-400 hover:text-slate-200 hover:bg-[#161b22]'
                  }`}
                >
                  {t === 'Excitatory' ? 'Exc (E)' : t === 'Inhibitory' ? 'Inh (I)' : 'Tonic (P)'}
                </button>
              ))}
            </div>
          </div>

          {/* Live Biophysical Telemetry Gauges */}
          <div className="bg-[#0b0e14] p-3 rounded-lg border border-[#212836] space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className="text-slate-400 flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5 text-amber-400" /> Voltage (v):
              </span>
              <span className="text-cyan-300 font-bold">{currentVoltage.toFixed(1)} mV</span>
            </div>

            {/* Local Transmitter Concentration */}
            <div>
              <div className="flex items-center justify-between text-[11px] font-mono mb-1">
                <span className="text-slate-400 flex items-center gap-1.5">
                  <FlaskConical className="w-3.5 h-3.5 text-cyan-400" /> Transmitter Pool (C):
                </span>
                <span className="text-cyan-400">{currentTransmitter.toFixed(2)}</span>
              </div>
              <div className="w-full h-1.5 bg-[#161b22] rounded-full overflow-hidden">
                <div 
                  className="h-full bg-cyan-400 transition-all duration-75"
                  style={{ width: `${Math.min(100, currentTransmitter * 25)}%` }}
                />
              </div>
            </div>

            {/* Local Glucose Metabolic State */}
            <div>
              <div className="flex items-center justify-between text-[11px] font-mono mb-1">
                <span className="text-slate-400 flex items-center gap-1.5">
                  <BatteryMedium className={`w-3.5 h-3.5 ${currentGlucose < 0.2 ? 'text-rose-400 animate-pulse' : 'text-emerald-400'}`} />
                  Nutrient Saturation (Glc):
                </span>
                <span className={currentGlucose < 0.2 ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                  {(currentGlucose * 100).toFixed(0)}%
                </span>
              </div>
              <div className="w-full h-1.5 bg-[#161b22] rounded-full overflow-hidden">
                <div 
                  className={`h-full transition-all duration-75 ${
                    currentGlucose < 0.2 ? 'bg-rose-500' : currentGlucose < 0.5 ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                  style={{ width: `${Math.min(100, currentGlucose * 100)}%` }}
                />
              </div>
            </div>

            {/* Goldman Resting/Threshold Potential & Hopfield Theta */}
            <div className="pt-2 border-t border-[#1c2331] space-y-1.5 font-mono text-[10.5px]">
              <div className="flex items-center justify-between">
                <span className="text-slate-400 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-purple-400" />
                  Goldman E_rest:
                </span>
                <span className="text-sky-300 font-bold">{currentGoldman.toFixed(2)} mV</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Hopfield Threshold (θ_i):</span>
                <span className="text-purple-300 font-bold">{currentTheta.toFixed(3)}</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[9.5px] text-slate-400 pt-1">
                <div className="bg-[#111620] px-2 py-1 rounded border border-[#1c2331] flex justify-between">
                  <span>[Na+]in:</span>
                  <span className="text-amber-300">{currentNaIn.toFixed(1)} mM</span>
                </div>
                <div className="bg-[#111620] px-2 py-1 rounded border border-[#1c2331] flex justify-between">
                  <span>[K+]out:</span>
                  <span className="text-cyan-300">{currentKOut.toFixed(1)} mM</span>
                </div>
              </div>
              <div className="flex justify-between text-[9.5px] text-slate-400 bg-[#111620] px-2 py-1 rounded border border-[#1c2331]">
                <span>P_K: <strong className="text-slate-200">{currentPK.toFixed(2)}</strong></span>
                <span>P_Na: <strong className="text-slate-200">{currentPNa.toFixed(3)}</strong></span>
                <span>P_Cl: <strong className="text-slate-200">{currentPCl.toFixed(2)}</strong></span>
              </div>
            </div>
          </div>

          {/* Izhikevich Dynamics */}
          <div className="space-y-2.5">
            <h3 className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Izhikevich Parameters
            </h3>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Recovery Scale (a):</span>
                <span className="font-mono text-slate-200">{selectedNode.izhikevich.a.toFixed(3)}</span>
              </div>
              <input
                type="range"
                min="0.005"
                max="0.15"
                step="0.005"
                value={selectedNode.izhikevich.a}
                onChange={(e) => updateNode(selectedNode.id, {
                  izhikevich: { ...selectedNode.izhikevich, a: parseFloat(e.target.value) }
                })}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Sensitivity (b):</span>
                <span className="font-mono text-slate-200">{selectedNode.izhikevich.b.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0.05"
                max="0.35"
                step="0.01"
                value={selectedNode.izhikevich.b}
                onChange={(e) => updateNode(selectedNode.id, {
                  izhikevich: { ...selectedNode.izhikevich, b: parseFloat(e.target.value) }
                })}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Reset Voltage (c):</span>
                <span className="font-mono text-slate-200">{selectedNode.izhikevich.c.toFixed(1)} mV</span>
              </div>
              <input
                type="range"
                min="-75"
                max="-45"
                step="0.5"
                value={selectedNode.izhikevich.c}
                onChange={(e) => updateNode(selectedNode.id, {
                  izhikevich: { ...selectedNode.izhikevich, c: parseFloat(e.target.value) }
                })}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Reset Increment (d):</span>
                <span className="font-mono text-slate-200">{selectedNode.izhikevich.d.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min="0.0"
                max="10.0"
                step="0.5"
                value={selectedNode.izhikevich.d}
                onChange={(e) => updateNode(selectedNode.id, {
                  izhikevich: { ...selectedNode.izhikevich, d: parseFloat(e.target.value) }
                })}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>
          </div>

          {/* Local Chemical Micro-Domain Parameters */}
          <div className="space-y-2.5 pt-2 border-t border-[#212836]">
            <h3 className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <FlaskConical className="w-3.5 h-3.5 text-cyan-400" />
              Local Chemical Kinetics
            </h3>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Transmitter Reuptake (τ):</span>
                <span className="font-mono text-slate-200">{selectedNode.chemical.tau_clearance_ms.toFixed(1)} ms</span>
              </div>
              <input
                type="range"
                min="0.5"
                max="15.0"
                step="0.5"
                value={selectedNode.chemical.tau_clearance_ms}
                onChange={(e) => updateNode(selectedNode.id, {
                  chemical: { ...selectedNode.chemical, tau_clearance_ms: parseFloat(e.target.value) }
                })}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Spike Release (Q):</span>
                <span className="font-mono text-slate-200">{selectedNode.chemical.q_release.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0.1"
                max="3.0"
                step="0.1"
                value={selectedNode.chemical.q_release}
                onChange={(e) => updateNode(selectedNode.id, {
                  chemical: { ...selectedNode.chemical, q_release: parseFloat(e.target.value) }
                })}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Glucose Recovery Rate:</span>
                <span className="font-mono text-slate-200">{selectedNode.chemical.glc_replenish_rate.toFixed(3)}</span>
              </div>
              <input
                type="range"
                min="0.005"
                max="0.15"
                step="0.005"
                value={selectedNode.chemical.glc_replenish_rate}
                onChange={(e) => updateNode(selectedNode.id, {
                  chemical: { ...selectedNode.chemical, glc_replenish_rate: parseFloat(e.target.value) }
                })}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Nutrient Saturation Max (Glc):</span>
                <span className="font-mono text-emerald-300">{(selectedNode.chemical.glc_max * 100).toFixed(0)}%</span>
              </div>
              <input
                type="range"
                min="0.10"
                max="1.00"
                step="0.05"
                value={selectedNode.chemical.glc_max}
                onChange={(e) => updateNode(selectedNode.id, {
                  chemical: { ...selectedNode.chemical, glc_max: parseFloat(e.target.value) }
                })}
                className="w-full accent-emerald-400 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Energy Cost / Spike:</span>
                <span className="font-mono text-slate-200">{selectedNode.chemical.glc_cost_per_spike.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0.01"
                max="0.20"
                step="0.01"
                value={selectedNode.chemical.glc_cost_per_spike}
                onChange={(e) => updateNode(selectedNode.id, {
                  chemical: { ...selectedNode.chemical, glc_cost_per_spike: parseFloat(e.target.value) }
                })}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>
          </div>

          {/* Goldman Permeabilities & Ion Pump Controls */}
          <div className="space-y-2.5 pt-2 border-t border-[#212836]">
            <h3 className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-purple-400" />
              Goldman Permeabilities &amp; ATPase Pump
            </h3>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Potassium Permeability (P_K):</span>
                <span className="font-mono text-slate-200">{selectedNode.chemical.p_k_base.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0.40"
                max="2.00"
                step="0.05"
                value={selectedNode.chemical.p_k_base}
                onChange={(e) => updateNode(selectedNode.id, {
                  chemical: { ...selectedNode.chemical, p_k_base: parseFloat(e.target.value) }
                })}
                className="w-full accent-purple-400 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Sodium Permeability (P_Na):</span>
                <span className="font-mono text-slate-200">{selectedNode.chemical.p_na_base.toFixed(3)}</span>
              </div>
              <input
                type="range"
                min="0.01"
                max="0.25"
                step="0.005"
                value={selectedNode.chemical.p_na_base}
                onChange={(e) => updateNode(selectedNode.id, {
                  chemical: { ...selectedNode.chemical, p_na_base: parseFloat(e.target.value) }
                })}
                className="w-full accent-purple-400 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Chloride Permeability (P_Cl):</span>
                <span className="font-mono text-slate-200">{selectedNode.chemical.p_cl_base.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0.02"
                max="0.40"
                step="0.02"
                value={selectedNode.chemical.p_cl_base}
                onChange={(e) => updateNode(selectedNode.id, {
                  chemical: { ...selectedNode.chemical, p_cl_base: parseFloat(e.target.value) }
                })}
                className="w-full accent-purple-400 cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Na+/K+-ATPase Pump Rate:</span>
                <span className="font-mono text-slate-200">{selectedNode.chemical.pump_rate.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0.01"
                max="0.25"
                step="0.01"
                value={selectedNode.chemical.pump_rate}
                onChange={(e) => updateNode(selectedNode.id, {
                  chemical: { ...selectedNode.chemical, pump_rate: parseFloat(e.target.value) }
                })}
                className="w-full accent-emerald-400 cursor-pointer"
              />
            </div>
          </div>
        </div>
      )}

      {/* SYNAPSE / AXON INSPECTOR */}
      {selectedEdge && (() => {
        const srcNode = nodes.find(n => n.id === selectedEdge.source);
        const dstNode = nodes.find(n => n.id === selectedEdge.target);
        const edgeDiam = selectedEdge.diameter_um ?? 0.60;
        const bio = (srcNode && dstNode) ? computeAxonBiophysics(srcNode.position, dstNode.position, edgeDiam) : null;
        const distUm = selectedEdge.distance_um ?? bio?.distUm ?? 100.0;
        const velocity = bio ? (bio.velocityUmPerMs / 1000.0).toFixed(2) : '0.46'; // m/s
        const attenuationPct = bio ? (bio.attenuation * 100).toFixed(1) : '100.0';

        return (
          <div className="p-3.5 space-y-4 text-xs">
            {/* Top Info Banner */}
            <div className="bg-[#0b0e14] p-3 rounded-lg border border-[#212836] text-[11px] font-mono space-y-1 text-slate-300">
              <div className="flex justify-between">
                <span>Source: <span className="text-cyan-400 font-bold">Neuron #{selectedEdge.source}</span></span>
                <span>Target: <span className="text-emerald-400 font-bold">Neuron #{selectedEdge.target}</span></span>
              </div>
              <div className="flex justify-between text-slate-400 pt-1 border-t border-[#1c2331]">
                <span className="flex items-center gap-1">
                  <Compass className="w-3 h-3 text-cyan-400" /> Physical Distance:
                </span>
                <span className="font-mono text-cyan-300">{distUm.toFixed(0)} μm ({(distUm / 1000).toFixed(2)} mm)</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span className="flex items-center gap-1">
                  <Gauge className="w-3 h-3 text-emerald-400" /> Conduction Velocity:
                </span>
                <span className="font-mono text-emerald-300">{velocity} m/s</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Cable Attenuation:</span>
                <span className="font-mono text-amber-300">{attenuationPct}% signal</span>
              </div>
            </div>

            <div className="space-y-3.5">
              {/* Axon Diameter Slider */}
              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span>Axon Diameter (d):</span>
                  <span className="font-mono text-cyan-300 font-bold">{edgeDiam.toFixed(2)} μm</span>
                </div>
                <input
                  type="range"
                  min="0.10"
                  max="2.50"
                  step="0.05"
                  value={edgeDiam}
                  onChange={(e) => {
                    const newDiam = parseFloat(e.target.value);
                    const newDelay = (srcNode && dstNode)
                      ? Number(computeAxonBiophysics(srcNode.position, dstNode.position, newDiam).delayMs.toFixed(2))
                      : selectedEdge.delay_ms;
                    updateEdge(selectedEdge.id, selectedEdge.weight, newDelay, newDiam);
                  }}
                  className="w-full accent-cyan-400 cursor-pointer"
                />
              </div>

              {/* Synaptic Weight Slider */}
              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span>Synaptic Weight:</span>
                  <span className="font-mono text-cyan-300 font-bold">{selectedEdge.weight.toFixed(2)} pA</span>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="35.0"
                  step="0.2"
                  value={selectedEdge.weight}
                  onChange={(e) => updateEdge(selectedEdge.id, parseFloat(e.target.value), selectedEdge.delay_ms, edgeDiam)}
                  className="w-full accent-cyan-400 cursor-pointer"
                />
              </div>

              {/* Conduction Delay Slider */}
              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span>Axon Conduction Delay:</span>
                  <span className="font-mono text-emerald-300 font-bold">{selectedEdge.delay_ms.toFixed(2)} ms</span>
                </div>
                <input
                  type="range"
                  min="0.05"
                  max="12.0"
                  step="0.05"
                  value={selectedEdge.delay_ms}
                  onChange={(e) => updateEdge(selectedEdge.id, selectedEdge.weight, parseFloat(e.target.value), edgeDiam)}
                  className="w-full accent-emerald-400 cursor-pointer"
                />
                {bio && (
                  <button
                    onClick={() => updateEdge(selectedEdge.id, selectedEdge.weight, Number(bio.delayMs.toFixed(2)), edgeDiam)}
                    className="mt-1.5 text-[10px] text-cyan-400 hover:text-cyan-300 underline font-mono block"
                  >
                    Reset to Biophysical Delay ({bio.delayMs.toFixed(2)} ms)
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
