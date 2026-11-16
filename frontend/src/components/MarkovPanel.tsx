import React, { useMemo } from 'react';
import { useCircuitStore, calculateRequiredSimulations } from '../store/circuitStore';
import { GitBranch, Play, Sparkles, Clock, Activity, AlertTriangle, ShieldCheck } from 'lucide-react';

export const MarkovPanel: React.FC = () => {
  const {
    nodes,
    edges,
    monteCarloConfig,
    monteCarloResult,
    isRunningMonteCarlo,
    updateMonteCarloConfig,
    runMonteCarlo,
    selectNode,
    selectEdge,
  } = useCircuitStore();

  const recommendedTrials = useMemo(() => {
    return calculateRequiredSimulations(nodes.length, edges.length, monteCarloConfig.confidence ?? 0.95, monteCarloConfig.error_margin ?? 0.05);
  }, [nodes.length, edges.length, monteCarloConfig.confidence, monteCarloConfig.error_margin]);

  // Compute circular coordinates for the 2D Markov Chain state diagram
  const graphNodes = useMemo(() => {
    const N = nodes.length;
    const radius = N <= 2 ? 48 : 66;
    const cx = 135;
    const cy = 92;

    return nodes.map((n, idx) => {
      const angle = (2 * Math.PI * idx) / Math.max(1, N) - Math.PI / 2;
      return {
        ...n,
        x: N === 1 ? cx : cx + radius * Math.cos(angle),
        y: N === 1 ? cy : cy + radius * Math.sin(angle),
      };
    });
  }, [nodes]);

  const nodePosMap = useMemo(() => {
    const map = new Map<number, { x: number; y: number }>();
    for (const gn of graphNodes) {
      map.set(gn.id, { x: gn.x, y: gn.y });
    }
    return map;
  }, [graphNodes]);

  return (
    <div className="w-full bg-[#111620] flex flex-col h-full overflow-y-auto select-none p-3.5 space-y-4 text-xs">
      {/* Header & Run Button */}
      <div className="flex items-center justify-between border-b border-[#212836] pb-3">
        <div className="flex items-center gap-2">
          <GitBranch className="w-4 h-4 text-emerald-400" />
          <div>
            <h2 className="text-xs font-bold text-slate-100 uppercase tracking-wide">
              Markov Chain & WANN Batch
            </h2>
            <p className="text-[10px] text-slate-400">
              Stochastic weight, axon diameter & chemical resampling
            </p>
          </div>
        </div>

        <button
          onClick={runMonteCarlo}
          disabled={isRunningMonteCarlo || nodes.length === 0}
          className={`px-3 py-1.5 rounded-lg font-semibold text-xs flex items-center gap-1.5 shadow transition-all ${
            isRunningMonteCarlo
              ? 'bg-emerald-900/50 text-emerald-300 cursor-wait'
              : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/20'
          }`}
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          {isRunningMonteCarlo ? 'Running...' : `Run ${monteCarloConfig.num_trials}x`}
        </button>
      </div>

      {/* Stochastic Resampling Controls */}
      <div className="bg-[#0b0e14] p-3 rounded-lg border border-[#212836] space-y-2.5">
        <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
          <Sparkles className="w-3 h-3 text-cyan-400" />
          Uncontrolled Biological Variance Parameters
        </div>

        {/* Statistical Sample Auto-Calibration */}
        <div className="bg-[#111620] p-2 rounded border border-[#1e2638] flex items-center justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-slate-300 font-semibold text-[11px]">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Statistical Confidence Bounds</span>
            </div>
            <div className="text-[10px] text-slate-400 font-mono">
              Rec: <span className="text-emerald-300 font-bold">{recommendedTrials} trials</span> (95% Conf, ±5% err)
            </div>
          </div>
          <button
            onClick={() => updateMonteCarloConfig({ num_trials: recommendedTrials, auto_calibrate: true })}
            className="px-2 py-1 bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border border-emerald-700/60 rounded text-[10px] font-mono transition-colors"
          >
            Auto-Calibrate
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
              <span>Iterations (X):</span>
              <span className="font-mono text-emerald-300 font-bold">{monteCarloConfig.num_trials}</span>
            </div>
            <input
              type="range"
              min="10"
              max="1000"
              step="10"
              value={monteCarloConfig.num_trials}
              onChange={(e) => updateMonteCarloConfig({ num_trials: parseInt(e.target.value, 10), auto_calibrate: false })}
              className="w-full accent-emerald-400 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
              <span>Trial Duration:</span>
              <span className="font-mono text-slate-200">{monteCarloConfig.trial_duration_ms} ms</span>
            </div>
            <input
              type="range"
              min="30"
              max="250"
              step="10"
              value={monteCarloConfig.trial_duration_ms}
              onChange={(e) => updateMonteCarloConfig({ trial_duration_ms: parseFloat(e.target.value) })}
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
              <span>Weight QPN σ:</span>
              <span className="font-mono text-cyan-300">{monteCarloConfig.weight_sigma.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min="0.05"
              max="1.00"
              step="0.05"
              value={monteCarloConfig.weight_sigma}
              onChange={(e) => updateMonteCarloConfig({ weight_sigma: parseFloat(e.target.value) })}
              className="w-full accent-cyan-400 cursor-pointer"
              title="Log-normal sigma for synaptic quantal weight resampling"
            />
          </div>

          <div>
            <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
              <span>Axon Diam σ:</span>
              <span className="font-mono text-cyan-300">{monteCarloConfig.diameter_sigma.toFixed(2)} µm</span>
            </div>
            <input
              type="range"
              min="0.05"
              max="0.60"
              step="0.05"
              value={monteCarloConfig.diameter_sigma}
              onChange={(e) => updateMonteCarloConfig({ diameter_sigma: parseFloat(e.target.value) })}
              className="w-full accent-cyan-400 cursor-pointer"
              title="Log-normal sigma for axon diameter (conduction velocity delay variance)"
            />
          </div>

          <div>
            <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
              <span>Chemical Jitter:</span>
              <span className="font-mono text-amber-300">±{(monteCarloConfig.chem_jitter * 100).toFixed(0)}%</span>
            </div>
            <input
              type="range"
              min="0.0"
              max="0.50"
              step="0.05"
              value={monteCarloConfig.chem_jitter}
              onChange={(e) => updateMonteCarloConfig({ chem_jitter: parseFloat(e.target.value) })}
              className="w-full accent-amber-400 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
              <span>Causal Window:</span>
              <span className="font-mono text-slate-200">{monteCarloConfig.causal_window_ms.toFixed(0)} ms</span>
            </div>
            <input
              type="range"
              min="5"
              max="40"
              step="1"
              value={monteCarloConfig.causal_window_ms}
              onChange={(e) => updateMonteCarloConfig({ causal_window_ms: parseFloat(e.target.value) })}
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>
        </div>
      </div>

      {/* Results View */}
      {!monteCarloResult ? (
        <div className="bg-[#0b0e14] border border-[#212836] rounded-lg p-5 text-center text-slate-500">
          <GitBranch className="w-7 h-7 mx-auto mb-2 opacity-40" />
          <p className="text-[11px]">
            Click <span className="text-emerald-400 font-semibold">Run {monteCarloConfig.num_trials}x</span> to resample weights, axon diameters, and chemical states across {monteCarloConfig.num_trials} independent trials and compute the Markov transition chain.
          </p>
        </div>
      ) : (
        <>
          {/* Summary Bar */}
          <div className="flex items-center justify-between bg-[#0b0e14] px-3 py-2 rounded-lg border border-[#212836] font-mono text-[10px]">
            <span className="text-slate-400 flex items-center gap-1">
              <Clock className="w-3 h-3 text-cyan-400" />
              Computed {monteCarloResult.num_trials} trials in{' '}
              <span className="text-cyan-300 font-bold">{monteCarloResult.wall_time_ms.toFixed(1)} ms</span>
            </span>
            <span className="text-emerald-400 font-bold">OpenMP SIMD</span>
          </div>

          {/* 1. Interactive 2D Markov State Transition Diagram */}
          <div className="bg-[#0b0e14] rounded-lg border border-[#212836] p-2.5">
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
              Markov State Diagram P(Target Fires | Source Fires)
            </div>
            <svg viewBox="0 0 270 185" className="w-full h-44 bg-[#07090e] rounded border border-[#1a2230]">
              <defs>
                <marker
                  id="arrow-high"
                  viewBox="0 0 10 10"
                  refX="22"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#34d399" />
                </marker>
                <marker
                  id="arrow-mid"
                  viewBox="0 0 10 10"
                  refX="22"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#fbbf24" />
                </marker>
                <marker
                  id="arrow-low"
                  viewBox="0 0 10 10"
                  refX="22"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
                </marker>
              </defs>

              {/* Directed Edges with Transition Probabilities */}
              {monteCarloResult.edge_stats.map((es) => {
                const s = nodePosMap.get(es.source_id);
                const t = nodePosMap.get(es.target_id);
                if (!s || !t) return null;

                const p = es.transition_probability;
                const stroke = p >= 0.65 ? '#34d399' : p >= 0.25 ? '#fbbf24' : '#64748b';
                const marker = p >= 0.65 ? 'url(#arrow-high)' : p >= 0.25 ? 'url(#arrow-mid)' : 'url(#arrow-low)';
                const mx = (s.x + t.x) / 2;
                const my = (s.y + t.y) / 2 - 5;

                return (
                  <g
                    key={es.edge_id}
                    onClick={() => selectEdge(es.edge_id)}
                    className="cursor-pointer"
                  >
                    <line
                      x1={s.x}
                      y1={s.y}
                      x2={t.x}
                      y2={t.y}
                      stroke={stroke}
                      strokeWidth={Math.max(1.2, p * 3.5)}
                      strokeOpacity={0.35 + 0.65 * p}
                      markerEnd={marker}
                    />
                    <rect
                      x={mx - 14}
                      y={my - 7}
                      width="28"
                      height="12"
                      rx="3"
                      fill="#0b0e14"
                      stroke="#212836"
                    />
                    <text
                      x={mx}
                      y={my + 2}
                      textAnchor="middle"
                      fill={stroke}
                      fontSize="8"
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight="bold"
                    >
                      {(p * 100).toFixed(0)}%
                    </text>
                  </g>
                );
              })}

              {/* State Nodes */}
              {graphNodes.map((gn) => {
                const ns = monteCarloResult.node_stats.find(n => n.node_id === gn.id);
                const fill =
                  gn.type === 'Inhibitory' ? '#e11d48' : gn.type === 'Pacemaker' ? '#9333ea' : '#2563eb';
                return (
                  <g
                    key={gn.id}
                    onClick={() => selectNode(gn.id)}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={gn.x}
                      cy={gn.y}
                      r="13"
                      fill={fill}
                      stroke="#e2e8f0"
                      strokeWidth="1.2"
                    />
                    <text
                      x={gn.x}
                      y={gn.y + 3}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight="bold"
                    >
                      #{gn.id}
                    </text>
                    {ns && (
                      <text
                        x={gn.x}
                        y={gn.y + 23}
                        textAnchor="middle"
                        fill="#94a3b8"
                        fontSize="7.5"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {ns.mean_firing_rate_hz.toFixed(0)}Hz
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* 2. N x N Markov Transition Probability Matrix */}
          <div className="bg-[#0b0e14] rounded-lg border border-[#212836] p-2.5">
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">
              Transition Matrix P(Col Fires | Row Fires)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse font-mono text-[10px]">
                <thead>
                  <tr>
                    <th className="p-1 text-left text-slate-500 border-b border-[#212836]">Src \ Dst</th>
                    {monteCarloResult.node_ids.map((id) => (
                      <th key={id} className="p-1 text-center text-slate-300 border-b border-[#212836]">
                        #{id}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {monteCarloResult.node_ids.map((rowId, rIdx) => (
                    <tr key={rowId} className="border-b border-[#161b22]">
                      <td className="p-1 font-bold text-slate-300">#{rowId}</td>
                      {monteCarloResult.node_ids.map((colId, cIdx) => {
                        const N = monteCarloResult.node_ids.length;
                        const prob = monteCarloResult.transition_matrix[rIdx * N + cIdx] ?? 0;
                        const isSelf = rIdx === cIdx;
                        const bg = isSelf
                          ? 'transparent'
                          : `rgba(16, 185, 129, ${Math.min(0.85, prob * 0.9)})`;
                        return (
                          <td
                            key={colId}
                            style={{ backgroundColor: bg }}
                            className="p-1 text-center rounded"
                          >
                            {isSelf ? (
                              <span className="text-slate-600">—</span>
                            ) : (
                              <span className={prob >= 0.4 ? 'text-white font-bold' : 'text-slate-400'}>
                                {(prob * 100).toFixed(0)}%
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 3. Resampled Edge Breakdown */}
          {monteCarloResult.edge_stats.length > 0 && (
            <div className="bg-[#0b0e14] rounded-lg border border-[#212836] p-2.5 space-y-2">
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <Activity className="w-3 h-3 text-emerald-400" />
                Synapse Resampling & Latency Telemetry
              </div>
              <div className="space-y-1.5">
                {monteCarloResult.edge_stats.map((es) => (
                  <div
                    key={es.edge_id}
                    onClick={() => selectEdge(es.edge_id)}
                    className="p-2 rounded bg-[#111620] border border-[#212836] hover:border-cyan-500/50 cursor-pointer font-mono text-[10px] space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-slate-200 font-bold">
                        #{es.source_id} → #{es.target_id}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded font-bold ${
                          es.transition_probability >= 0.65
                            ? 'bg-emerald-950 text-emerald-300'
                            : es.transition_probability >= 0.25
                            ? 'bg-amber-950 text-amber-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        P = {(es.transition_probability * 100).toFixed(1)}%
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-400 text-[9.5px]">
                      <span>W: {es.mean_sampled_weight.toFixed(1)} ± {es.std_sampled_weight.toFixed(1)} pA</span>
                      <span>Delay: {es.mean_sampled_delay_ms.toFixed(2)} ± {es.std_sampled_delay_ms.toFixed(2)} ms</span>
                    </div>
                    <div className="flex justify-between text-slate-400 text-[9.5px]">
                      <span>Dist: {es.distance_um ? `${es.distance_um.toFixed(0)} μm` : 'N/A'}</span>
                      <span>Diam: {es.mean_sampled_diameter_um ? `${es.mean_sampled_diameter_um.toFixed(2)} μm` : '0.60 μm'}</span>
                    </div>
                    {es.mean_latency_ms > 0 && (
                      <div className="text-[9.5px] text-cyan-400">
                        Mean Spike-to-Spike Latency: {es.mean_latency_ms.toFixed(2)} ms
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 4. Metabolic Starvation Risk */}
          <div className="bg-[#0b0e14] rounded-lg border border-[#212836] p-2.5 space-y-1.5">
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <AlertTriangle className="w-3 h-3 text-amber-400" />
              Node Firing & Metabolic Starvation Risk
            </div>
            {monteCarloResult.node_stats.map((ns) => (
              <div
                key={ns.node_id}
                onClick={() => selectNode(ns.node_id)}
                className="flex items-center justify-between p-1.5 rounded bg-[#111620] border border-[#212836] font-mono text-[10px] cursor-pointer hover:border-cyan-500/40"
              >
                <span className="text-slate-200 font-bold">Neuron #{ns.node_id}</span>
                <span className="text-cyan-300">{ns.mean_firing_rate_hz.toFixed(1)} Hz</span>
                <span className={ns.starvation_probability > 0.1 ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                  Min Glc: {(ns.mean_glucose_min * 100).toFixed(0)}%
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
