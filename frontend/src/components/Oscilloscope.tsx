import React, { useRef, useEffect } from 'react';
import { useCircuitStore } from '../store/circuitStore';
import { Activity } from 'lucide-react';

export const Oscilloscope: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { selectedNodeId, voltageHistory, nodes } = useCircuitStore();

  const selectedNode = nodes.find(n => n.id === selectedNodeId);
  const history = selectedNodeId ? voltageHistory[selectedNodeId] : null;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Handle high-DPI
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;

    // Clear background
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, 0, width, height);

    // Grid lines: -70mV, -50mV, 0mV, +30mV
    // Map -80mV to height, +40mV to 0
    const vMin = -80.0;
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

    // Draw Resting line (-65mV)
    const yRest = getY(-65.0);
    ctx.strokeStyle = '#22d3ee22';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, yRest);
    ctx.lineTo(width, yRest);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw Spike Threshold (+30mV)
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

    // Draw waveform trace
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

    // Draw glow on latest point
    const lastX = (values.length - 1) * stepX;
    const lastY = getY(values[values.length - 1]);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(lastX, lastY, 3, 0, Math.PI * 2);
    ctx.fill();

  }, [history, selectedNodeId]);

  return (
    <div className="h-44 bg-[#0b0e14] border-t border-[#212836] p-2 flex flex-col select-none">
      <div className="flex items-center justify-between px-2 mb-1">
        <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-300">
          <Activity className="w-3.5 h-3.5 text-cyan-400" />
          <span>OSCILLOSCOPE: {selectedNode ? `Neuron #${selectedNode.id} (v(t))` : 'No Node Selected'}</span>
        </div>
        {selectedNode && history && history.values.length > 0 && (
          <span className="font-mono text-xs text-cyan-300 font-bold">
            {history.values[history.values.length - 1].toFixed(1)} mV
          </span>
        )}
      </div>

      <div className="flex-1 relative rounded border border-[#212836]/60 overflow-hidden">
        <canvas ref={canvasRef} className="w-full h-full block" />
      </div>
    </div>
  );
};
