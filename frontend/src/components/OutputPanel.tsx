import React from 'react';
import { useCircuitStore } from '../store/circuitStore';
import { OutputDecodeMode } from '../types/circuit';
import { Cpu } from 'lucide-react';

export const OutputPanel: React.FC = () => {
  const { nodes, selectedNodeId, outputs, setOutputRule, latestTelemetry } = useCircuitStore();

  const selectedNode = nodes.find(n => n.id === selectedNodeId);
  const rule = (selectedNodeId && outputs[selectedNodeId]) ? outputs[selectedNodeId] : {
    target_neuron_id: selectedNodeId ?? 2,
    mode: 'SpikeCount' as OutputDecodeMode,
    window_ms: 50.0,
    threshold: 2.0,
  };

  const handleUpdate = (partial: any) => {
    if (!selectedNodeId) return;
    setOutputRule({ ...rule, target_neuron_id: selectedNodeId, ...partial });
  };

  // Find telemetry decision for selected node
  const decision = latestTelemetry?.output_decisions?.find(d => d.target_neuron_id === selectedNodeId);
  const isLogicHigh = decision?.boolean_decision ?? false;
  const rawMetric = decision?.raw_value ?? 0;
  const totalSpikes = decision?.total_spikes ?? 0;

  if (!selectedNode) {
    return (
      <div className="p-3 bg-[#111620] border-t border-[#212836] text-xs text-slate-500 text-center">
        Select a neuron to inspect or configure its output decoding rules.
      </div>
    );
  }

  return (
    <div className="p-3 bg-[#111620] border-t border-[#212836] space-y-3 text-xs select-none">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Cpu className="w-4 h-4 text-cyan-400" />
          <h3 className="font-bold text-slate-200 uppercase tracking-wider text-[11px]">
            Output Decoder: Neuron #{selectedNode.id}
          </h3>
        </div>

        {/* Live Boolean Logic State */}
        <div className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-mono font-bold transition-all ${
          isLogicHigh 
            ? 'bg-emerald-500 text-black shadow-lg shadow-emerald-500/30' 
            : 'bg-[#161b22] text-slate-400 border border-[#212836]'
        }`}>
          <span>LOGIC: {isLogicHigh ? "'1' (HIGH)" : "'0' (LOW)"}</span>
        </div>
      </div>

      {/* Mode Selector */}
      <div className="grid grid-cols-3 gap-1 bg-[#0b0e14] p-1 rounded-lg border border-[#212836]">
        {(['SpikeCount', 'FiringRateHz', 'FirstSpikeLatency'] as OutputDecodeMode[]).map((m) => (
          <button
            key={m}
            onClick={() => handleUpdate({ mode: m })}
            className={`py-1 rounded text-[10px] font-mono transition-all ${
              rule.mode === m
                ? 'bg-cyan-600 text-white font-bold'
                : 'text-slate-400 hover:text-slate-200 hover:bg-[#161b22]'
            }`}
          >
            {m === 'SpikeCount' ? 'Count (N)' : m === 'FiringRateHz' ? 'Rate (Hz)' : 'Latency (ms)'}
          </button>
        ))}
      </div>

      {/* Threshold & Window Sliders */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="flex justify-between text-[11px] text-slate-400 mb-1">
            <span>Threshold:</span>
            <span className="font-mono text-cyan-300 font-bold">
              {rule.threshold.toFixed(1)} {rule.mode === 'FiringRateHz' ? 'Hz' : rule.mode === 'SpikeCount' ? 'spikes' : 'ms'}
            </span>
          </div>
          <input
            type="range"
            min={rule.mode === 'FiringRateHz' ? "10" : "1"}
            max={rule.mode === 'FiringRateHz' ? "200" : "10"}
            step={rule.mode === 'FiringRateHz' ? "5" : "1"}
            value={rule.threshold}
            onChange={(e) => handleUpdate({ threshold: parseFloat(e.target.value) })}
            className="w-full accent-cyan-400 cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] text-slate-400 mb-1">
            <span>Window (ΔT):</span>
            <span className="font-mono text-slate-200">{rule.window_ms.toFixed(0)} ms</span>
          </div>
          <input
            type="range"
            min="10"
            max="200"
            step="5"
            value={rule.window_ms}
            onChange={(e) => handleUpdate({ window_ms: parseFloat(e.target.value) })}
            className="w-full accent-cyan-400 cursor-pointer"
          />
        </div>
      </div>

      {/* Metrics Summary */}
      <div className="bg-[#0b0e14] p-2.5 rounded border border-[#212836] flex items-center justify-between text-[11px] font-mono text-slate-300">
        <div>Current Metric: <span className="text-cyan-400 font-bold">{rawMetric.toFixed(1)}</span></div>
        <div className="text-slate-500">|</div>
        <div>Lifetime Spikes: <span className="text-emerald-400 font-bold">{totalSpikes}</span></div>
      </div>
    </div>
  );
};
