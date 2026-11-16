import React, { useRef, useEffect } from 'react';
import { useCircuitStore } from '../store/circuitStore';
import { computeGoldmanPotentialMv, computeHopfieldTheta } from '../utils/hopfieldSolver';
import { Activity } from 'lucide-react';

export const Oscilloscope: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { selectedNodeId, selectNode, voltageHistory, nodes, latestTelemetry, hopfieldResult } = useCircuitStore();

  const nodeIndex = selectedNodeId ? nodes.findIndex(n => n.id === selectedNodeId) : -1;
  const selectedNode = nodeIndex >= 0 ? nodes[nodeIndex] : undefined;
  const history = selectedNodeId ? voltageHistory[selectedNodeId] : null;

  const currentGoldmanMv = selectedNode
    ? (latestTelemetry?.goldman_mv?.[nodeIndex] ??
        computeGoldmanPotentialMv(
          selectedNode.chemical.p_k_base,
          selectedNode.chemical.p_na_base,
          selectedNode.chemical.p_cl_base,
          selectedNode.chemical.k_in_init,
          selectedNode.chemical.k_out_init,
          selectedNode.chemical.na_in_init,
          selectedNode.chemical.na_out_init,
          selectedNode.chemical.cl_in_init,
          selectedNode.chemical.cl_out_init
        ))
    : -69.28;

  const currentGlc = selectedNode
    ? (latestTelemetry?.glucose?.[nodeIndex] ?? selectedNode.chemical.glc_max)
    : 1.0;

  const currentTheta = selectedNode
    ? (latestTelemetry?.theta?.[nodeIndex] ?? computeHopfieldTheta(currentGoldmanMv, currentGlc))
    : 1.28;

  const liveHopfieldEnergy = latestTelemetry?.hopfield_energy ?? hopfieldResult?.current_hopfield_energy ?? 0.0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;

    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, 0, width, height);

    const vMin = -85.0;
    const vMax = 40.0;
    const getY = (v: number) => {
      const norm = (v - vMin) / (vMax - vMin);
      return height - norm * height;
    };

    ctx.strokeStyle = '#1a2230';
    ctx.lineWidth = 1;

    const gridVoltages = [-70, -50, -20, 0, 30];
    ctx.font = '9px JetBrains Mono, monospace';
    ctx.fillStyle = '#475569';

    for (const v of gridVoltages) {
      const y = getY(v);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
      ctx.fillText(`${v}mV`, 6, y - 3);
    }

    // Dynamic Goldman Resting / Threshold Potential Line E_rest(t)
    const yGoldman = getY(currentGoldmanMv);
    ctx.strokeStyle = '#a855f788';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(0, yGoldman);
    ctx.lineTo(width, yGoldman);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#c084fc';
    ctx.fillText(`E_rest (Goldman): ${currentGoldmanMv.toFixed(1)}mV`, 56, Math.max(12, yGoldman - 4));

    // Spike Reset Threshold (+30mV)
    const yThresh = getY(30.0);
    ctx.strokeStyle = '#f8717133';
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(0, yThresh);
    ctx.lineTo(width, yThresh);
    ctx.stroke();
    ctx.setLineDash([]);

    if (!history || history.values.length < 2) {
      ctx.fillStyle = '#64748b';
      ctx.font = '11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        selectedNode ? `Waiting for telemetry from Neuron #${selectedNode.id}...` : 'Select a neuron to view oscilloscope trace',
        width / 2,
        height / 2
      );
      ctx.textAlign = 'start';
      return;
    }

    const values = history.values;
    const stepX = width / (values.length - 1);

    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2;
    ctx.beginPath();

    for (let i = 0; i < values.length; ++i) {
      const x = i * stepX;
      const y = getY(values[i]);
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();

    const lastX = (values.length - 1) * stepX;
    const lastY = getY(values[values.length - 1]);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(lastX, lastY, 3, 0, Math.PI * 2);
    ctx.fill();

  }, [history, selectedNodeId, currentGoldmanMv, latestTelemetry?.step_count]);

  return (
    <div className="h-44 bg-[#0b0e14] border-t border-[#212836] p-2 flex flex-col select-none">
      <div className="flex items-center justify-between px-2 mb-1 gap-2">
        <div className="flex items-center gap-2 text-[11px] font-mono text-slate-300 min-w-0">
          <Activity className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="shrink-0">OSCILLOSCOPE: {selectedNode ? `Neuron #${selectedNode.id} (v(t))` : 'No Node Selected'}</span>
          {nodes.length > 0 && (
            <div className="flex items-center gap-1 ml-1 overflow-x-auto">
              {nodes.map((n) => (
                <button
                  key={n.id}
                  onClick={() => selectNode(n.id)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors ${
                    selectedNodeId === n.id
                      ? 'bg-cyan-600 text-white font-bold'
                      : 'bg-[#161b22] text-slate-400 hover:text-slate-200 border border-[#212836]'
                  }`}
                  title={`Monitor Neuron #${n.id} (${n.type})`}
                >
                  #{n.id}
                </button>
              ))}
            </div>
          )}
          {selectedNode && (
            <>
              <span className="text-slate-600 hidden md:inline">|</span>
              <span className="text-purple-300 hidden md:inline">E_rest: {currentGoldmanMv.toFixed(1)}mV</span>
              <span className="text-slate-600 hidden lg:inline">|</span>
              <span className="text-emerald-300 hidden lg:inline">θ_i: {currentTheta.toFixed(2)}</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-3 font-mono text-xs">
          <span className="text-amber-300 text-[11px]">
            Net E_H: {liveHopfieldEnergy.toFixed(2)}
          </span>
          {selectedNode && history && history.values.length > 0 && (
            <span className="text-cyan-300 font-bold">
              {history.values[history.values.length - 1].toFixed(1)} mV
            </span>
          )}
        </div>
      </div>

      <div className="flex-1 relative rounded border border-[#212836]/60 overflow-hidden">
        <canvas ref={canvasRef} className="w-full h-full block" />
      </div>
    </div>
  );
};
