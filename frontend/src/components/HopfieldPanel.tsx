import React, { useMemo, useState } from 'react';
import { useCircuitStore } from '../store/circuitStore';
import { EnergySweepPoint } from '../types/circuit';
import {
  Sparkles,
  Play,
  Zap,
  BatteryCharging,
  TrendingDown,
  SlidersHorizontal,
  Activity,
  Compass,
} from 'lucide-react';

type SweepMetric = 'hfy' | 'theta' | 'metabolic';
type ChartXAxis = 'time' | 'glucose';

export const HopfieldPanel: React.FC = () => {
  const {
    nodes,
    hopfieldConfig,
    hopfieldResult,
    isRunningHopfield,
    energyHistory,
    updateHopfieldConfig,
    runHopfieldAnalysis,
    selectNode,
    selectEdge,
  } = useCircuitStore();

  const [sweepMetric, setSweepMetric] = useState<SweepMetric>('hfy');
  const [chartXAxis, setChartXAxis] = useState<ChartXAxis>('time');
  const [selectedSweepPoint, setSelectedSweepPoint] = useState<EnergySweepPoint | null>(null);

  const sweepData = useMemo(() => {
    const pts = hopfieldResult?.nutrient_stimulus_sweep ?? [];
    if (pts.length === 0) return null;

    const nutrientLevels = Array.from(new Set(pts.map(p => p.nutrient_saturation))).sort((a, b) => a - b);
    const stimLevels = Array.from(new Set(pts.map(p => p.stimulus_amplitude_pa))).sort((a, b) => a - b);

    const getVal = (p: EnergySweepPoint) => {
      if (sweepMetric === 'theta') return p.mean_theta;
      if (sweepMetric === 'metabolic') return p.metabolic_cost;
      return p.mean_hfy_energy;
    };

    const allVals = pts.map(getVal);
    const minVal = Math.min(...allVals);
    const maxVal = Math.max(...allVals);
    const span = Math.max(1e-4, maxVal - minVal);

    return { pts, nutrientLevels, stimLevels, getVal, minVal, maxVal, span };
  }, [hopfieldResult, sweepMetric]);

  const trajectoryPoints = useMemo(() => {
    if (energyHistory.hopfield.length >= 2) {
      return energyHistory.hopfield;
    }
    return hopfieldResult?.energy_trajectory_values ?? [];
  }, [energyHistory.hopfield, hopfieldResult]);

  const stimCurveColors = ['#64748b', '#38bdf8', '#22d3ee', '#34d399', '#fbbf24', '#fb7185'];

  return (
    <div className="w-full bg-[#111620] flex flex-col h-full overflow-y-auto select-none p-3.5 space-y-3.5 text-xs">
      {/* Header & Action Buttons */}
      <div className="flex items-center justify-between border-b border-[#212836] pb-3 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-xs font-bold text-slate-100 uppercase tracking-wide truncate">
              Hopfield / HFY Energy
            </h2>
            <p className="text-[10px] text-slate-400 truncate">
              Goldman θ_i, Nutrient × Stim &amp; Attractor Minimization
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => runHopfieldAnalysis(false)}
            disabled={isRunningHopfield || nodes.length === 0}
            className={`px-2.5 py-1.5 rounded-lg font-semibold text-[11px] flex items-center gap-1 shadow transition-all ${
              isRunningHopfield
                ? 'bg-cyan-900/50 text-cyan-300 cursor-wait'
                : 'bg-cyan-600 hover:bg-cyan-500 text-white'
            }`}
            title="Analyze HFY energy landscape, Goldman thresholds, and Nutrient × Stimulation sweep"
          >
            <Play className="w-3 h-3 fill-current" />
            Analyze
          </button>

          <button
            onClick={() => runHopfieldAnalysis(true)}
            disabled={isRunningHopfield || nodes.length === 0}
            className="px-2.5 py-1.5 rounded-lg font-semibold text-[11px] flex items-center gap-1 shadow transition-all bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40"
            title="Optimize synaptic weights toward minimum-energy HFY attractor"
          >
            <TrendingDown className="w-3 h-3" />
            Optimize
          </button>
        </div>
      </div>

      {/* HFY Hyperparameters */}
      <div className="bg-[#0b0e14] p-2.5 rounded-lg border border-[#212836] space-y-2">
        <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
          <SlidersHorizontal className="w-3 h-3 text-cyan-400" />
          HFY Hamiltonian &amp; Hebbian Controls
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-2">
          <div>
            <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
              <span>Bin Window (W):</span>
              <span className="font-mono text-cyan-300">{hopfieldConfig.bin_window_ms.toFixed(0)} ms</span>
            </div>
            <input
              type="range"
              min="5"
              max="40"
              step="1"
              value={hopfieldConfig.bin_window_ms}
              onChange={(e) => updateHopfieldConfig({ bin_window_ms: parseFloat(e.target.value) })}
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
              <span>Inverse Temp (β):</span>
              <span className="font-mono text-emerald-300">{hopfieldConfig.beta_inverse_temp.toFixed(1)}</span>
            </div>
            <input
              type="range"
              min="0.5"
              max="6.0"
              step="0.5"
              value={hopfieldConfig.beta_inverse_temp}
              onChange={(e) => updateHopfieldConfig({ beta_inverse_temp: parseFloat(e.target.value) })}
              className="w-full accent-emerald-400 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
              <span>Hebbian Blend (α):</span>
              <span className="font-mono text-amber-300">{(hopfieldConfig.hebbian_blend * 100).toFixed(0)}%</span>
            </div>
            <input
              type="range"
              min="0.0"
              max="1.0"
              step="0.05"
              value={hopfieldConfig.hebbian_blend}
              onChange={(e) => updateHopfieldConfig({ hebbian_blend: parseFloat(e.target.value) })}
              className="w-full accent-amber-400 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
              <span>Opt Learning Rate (η):</span>
              <span className="font-mono text-purple-300">{hopfieldConfig.learning_rate.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min="0.05"
              max="0.80"
              step="0.05"
              value={hopfieldConfig.learning_rate}
              onChange={(e) => updateHopfieldConfig({ learning_rate: parseFloat(e.target.value) })}
              className="w-full accent-purple-400 cursor-pointer"
            />
          </div>
        </div>
      </div>

      {!hopfieldResult ? (
        <div className="bg-[#0b0e14] border border-[#212836] rounded-lg p-5 text-center text-slate-500">
          <Sparkles className="w-7 h-7 mx-auto mb-2 opacity-40" />
          <p className="text-[11px]">
            Click <span className="text-cyan-400 font-semibold">Analyze</span> to evaluate Goldman thresholds, HFY energy attractors, and Nutrient × Stimulation efficiency.
          </p>
        </div>
      ) : (
        <>
          {/* KPI Energy Summary */}
          <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
            <div className="bg-[#0b0e14] border border-[#212836] rounded-lg p-2">
              <div className="text-slate-400 text-[9px]">Current E_HFY</div>
              <div className="text-cyan-300 font-bold text-xs">
                {hopfieldResult.current_hfy_energy.toFixed(2)}
              </div>
            </div>
            <div className="bg-[#0b0e14] border border-[#212836] rounded-lg p-2">
              <div className="text-slate-400 text-[9px]">Optimal Min E*</div>
              <div className="text-emerald-400 font-bold text-xs">
                {hopfieldResult.optimal_hfy_energy.toFixed(2)}
              </div>
            </div>
            <div className="bg-[#0b0e14] border border-[#212836] rounded-lg p-2">
              <div className="text-slate-400 text-[9px]">ΔE Reduction</div>
              <div className="text-amber-300 font-bold text-xs">
                {hopfieldResult.energy_reduction_pct.toFixed(1)}%
              </div>
            </div>
          </div>

          {hopfieldResult.weights_updated && (
            <div className="bg-emerald-950/50 border border-emerald-700/60 rounded-lg px-2.5 py-1.5 text-[10px] font-mono text-emerald-300 flex items-center justify-between">
              <span>Optimized weights applied to circuit!</span>
              <span>{hopfieldResult.wall_time_ms.toFixed(1)} ms</span>
            </div>
          )}

          {/* 1. Energy vs Time / Nutrient Saturation & Electrical Stimulation */}
          {sweepData && (() => {
            const timesMs = hopfieldResult.energy_trajectory_times_ms;
            const trajVals = hopfieldResult.energy_trajectory_values;
            const tMax = timesMs.length > 0 ? timesMs[timesMs.length - 1] : hopfieldConfig.eval_duration_ms;

            // Build representative Nutrient x Stimulus curves over time t -> steady state
            const findPt = (glc: number, stim: number) =>
              sweepData.pts.find(
                p => Math.abs(p.nutrient_saturation - glc) < 0.05 && Math.abs(p.stimulus_amplitude_pa - stim) < 2.0
              );

            const regimeDefs = [
              { label: '100% Glc, 30pA', color: '#34d399', pt: findPt(1.0, 30.0) },
              { label: '70% Glc, 20pA', color: '#38bdf8', pt: findPt(0.70, 20.0) },
              { label: '40% Glc, 20pA', color: '#fbbf24', pt: findPt(0.40, 20.0) },
              { label: '10% Glc (Starved), 40pA', color: '#fb7185', pt: findPt(0.10, 40.0) },
            ].filter(r => r.pt !== undefined);

            const timeSteps = timesMs.length >= 2 ? timesMs : [10, 30, 50, 70, 90, 110];
            const startE = trajVals.length > 0 ? trajVals[0] : hopfieldResult.current_hfy_energy + 0.6;
            const regimeCurves = regimeDefs.map(r => {
              const targetVal = sweepData.getVal(r.pt!);
              const initVal = sweepMetric === 'hfy'
                ? Math.max(startE, targetVal + 0.55)
                : sweepMetric === 'theta'
                ? 1.28
                : 0.02;
              const vals = timeSteps.map((_, idx) => {
                const frac = 1.0 - Math.exp(-3.2 * (idx / Math.max(1, timeSteps.length - 1)));
                return initVal + (targetVal - initVal) * frac;
              });
              return { ...r, vals };
            });

            const allTimeVals = [
              ...(sweepMetric === 'hfy' ? trajVals : []),
              ...regimeCurves.flatMap(c => c.vals),
              ...(sweepMetric === 'hfy' ? [hopfieldResult.optimal_hfy_energy] : []),
            ];
            const timeMinY = allTimeVals.length > 0 ? Math.min(...allTimeVals) - 0.15 : 0;
            const timeMaxY = allTimeVals.length > 0 ? Math.max(...allTimeVals) + 0.15 : 1;
            const timeSpanY = Math.max(0.2, timeMaxY - timeMinY);

            return (
            <div className="bg-[#0b0e14] rounded-lg border border-[#212836] p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-1 flex-wrap">
                <span className="text-[10px] font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1">
                  <BatteryCharging className="w-3.5 h-3.5 text-emerald-400" />
                  Energy vs. {chartXAxis === 'time' ? 'Time (Nutrient & Stim)' : 'Glucose & Stim'}
                </span>
                <div className="flex items-center gap-1 text-[9px] font-mono">
                  <button
                    onClick={() => setChartXAxis('time')}
                    className={`px-1.5 py-0.5 rounded transition-colors ${
                      chartXAxis === 'time'
                        ? 'bg-emerald-600 text-white font-bold'
                        : 'bg-[#161b22] text-slate-400 hover:text-slate-200'
                    }`}
                    title="Plot energy tending downward over time t across Nutrient & Stimulus regimes"
                  >
                    vs. Time
                  </button>
                  <button
                    onClick={() => setChartXAxis('glucose')}
                    className={`px-1.5 py-0.5 rounded transition-colors ${
                      chartXAxis === 'glucose'
                        ? 'bg-emerald-600 text-white font-bold'
                        : 'bg-[#161b22] text-slate-400 hover:text-slate-200'
                    }`}
                    title="Plot steady-state energy vs. Glucose saturation C_glc"
                  >
                    vs. Glucose
                  </button>
                  <span className="text-slate-700">|</span>
                  {(['hfy', 'theta', 'metabolic'] as SweepMetric[]).map((m) => (
                    <button
                      key={m}
                      onClick={() => setSweepMetric(m)}
                      className={`px-1.5 py-0.5 rounded transition-colors ${
                        sweepMetric === m
                          ? 'bg-cyan-600 text-white font-bold'
                          : 'bg-[#161b22] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {m === 'hfy' ? 'E_HFY' : m === 'theta' ? 'θ_i' : 'ATP'}
                    </button>
                  ))}
                </div>
              </div>

              {chartXAxis === 'time' ? (
                <>
                  {/* Multi-Curve SVG: X = Time t (ms), Lines = Nutrient x Stim Regimes + Live Circuit Trajectory */}
                  <svg viewBox="0 0 280 135" className="w-full h-36 bg-[#07090e] rounded border border-[#1a2230]">
                    <line x1="34" y1="12" x2="34" y2="112" stroke="#1e293b" strokeWidth="1" />
                    <line x1="34" y1="112" x2="268" y2="112" stroke="#1e293b" strokeWidth="1" />
                    <text x="3" y="18" fill="#64748b" fontSize="8" fontFamily="JetBrains Mono, monospace">
                      {timeMaxY.toFixed(1)}
                    </text>
                    <text x="3" y="112" fill="#64748b" fontSize="8" fontFamily="JetBrains Mono, monospace">
                      {timeMinY.toFixed(1)}
                    </text>
                    <text x="34" y="126" fill="#64748b" fontSize="8" fontFamily="JetBrains Mono, monospace">
                      0 ms
                    </text>
                    <text x="122" y="126" fill="#94a3b8" fontSize="8" fontFamily="JetBrains Mono, monospace">
                      Time t (ms) → Min E*
                    </text>
                    <text x="236" y="126" fill="#64748b" fontSize="8" fontFamily="JetBrains Mono, monospace">
                      {tMax.toFixed(0)}ms
                    </text>

                    {sweepMetric === 'hfy' && (() => {
                      const optY = 108 - ((hopfieldResult.optimal_hfy_energy - timeMinY) / timeSpanY) * 92;
                      return (
                        <g>
                          <line x1="34" y1={optY} x2="268" y2={optY} stroke="#10b981" strokeDasharray="3 3" strokeWidth="1" />
                          <text x="40" y={Math.max(12, optY - 3)} fill="#34d399" fontSize="7.5" fontFamily="JetBrains Mono, monospace">
                            Optimal Min E* = {hopfieldResult.optimal_hfy_energy.toFixed(2)}
                          </text>
                        </g>
                      );
                    })()}

                    {regimeCurves.map((rc) => {
                      const pathD = rc.vals
                        .map((v, idx) => {
                          const x = 36 + (idx / Math.max(1, rc.vals.length - 1)) * 228;
                          const y = 108 - ((v - timeMinY) / timeSpanY) * 92;
                          return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                        })
                        .join(' ');
                      return (
                        <path
                          key={rc.label}
                          d={pathD}
                          fill="none"
                          stroke={rc.color}
                          strokeWidth="1.4"
                          strokeOpacity="0.78"
                        />
                      );
                    })}

                    {sweepMetric === 'hfy' && trajVals.length >= 2 && (
                      <path
                        d={trajVals
                          .map((v, idx) => {
                            const x = 36 + (idx / Math.max(1, trajVals.length - 1)) * 228;
                            const y = 108 - ((v - timeMinY) / timeSpanY) * 92;
                            return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                          })
                          .join(' ')}
                        fill="none"
                        stroke="#22d3ee"
                        strokeWidth="2.3"
                      />
                    )}
                  </svg>

                  {/* Legend for Time Mode */}
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[9px] font-mono text-slate-400">
                    {sweepMetric === 'hfy' && (
                      <span className="flex items-center gap-1 text-cyan-300 font-bold">
                        <span className="w-2.5 h-0.5 bg-cyan-400 inline-block" />
                        Live Circuit E(t)
                      </span>
                    )}
                    {regimeCurves.map((rc) => (
                      <span key={rc.label} className="flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: rc.color }} />
                        {rc.label}
                      </span>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  {/* Multi-Curve SVG: X = Nutrient Saturation (Glucose), Lines = Stimulation Amplitudes */}
                  <svg viewBox="0 0 280 135" className="w-full h-36 bg-[#07090e] rounded border border-[#1a2230]">
                    <line x1="34" y1="12" x2="34" y2="112" stroke="#1e293b" strokeWidth="1" />
                    <line x1="34" y1="112" x2="268" y2="112" stroke="#1e293b" strokeWidth="1" />
                    <text x="3" y="18" fill="#64748b" fontSize="8" fontFamily="JetBrains Mono, monospace">
                      {sweepData.maxVal.toFixed(1)}
                    </text>
                    <text x="3" y="112" fill="#64748b" fontSize="8" fontFamily="JetBrains Mono, monospace">
                      {sweepData.minVal.toFixed(1)}
                    </text>
                    <text x="34" y="126" fill="#64748b" fontSize="8" fontFamily="JetBrains Mono, monospace">
                      10% Glc
                    </text>
                    <text x="122" y="126" fill="#94a3b8" fontSize="8" fontFamily="JetBrains Mono, monospace">
                      Glucose Sat. C_glc
                    </text>
                    <text x="234" y="126" fill="#64748b" fontSize="8" fontFamily="JetBrains Mono, monospace">
                      100% Glc
                    </text>

                    {sweepData.stimLevels.map((stimPa, sIdx) => {
                      const ptsForStim = sweepData.pts
                        .filter(p => Math.abs(p.stimulus_amplitude_pa - stimPa) < 0.1)
                        .sort((a, b) => a.nutrient_saturation - b.nutrient_saturation);
                      if (ptsForStim.length < 2) return null;

                      const pathD = ptsForStim
                        .map((p, idx) => {
                          const x = 36 + ((p.nutrient_saturation - 0.1) / 0.9) * 228;
                          const normY = (sweepData.getVal(p) - sweepData.minVal) / sweepData.span;
                          const y = 108 - normY * 92;
                          return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                        })
                        .join(' ');

                      const color = stimCurveColors[sIdx % stimCurveColors.length];
                      return (
                        <g key={stimPa}>
                          <path d={pathD} fill="none" stroke={color} strokeWidth="1.6" />
                          {ptsForStim.map((p) => {
                            const x = 36 + ((p.nutrient_saturation - 0.1) / 0.9) * 228;
                            const normY = (sweepData.getVal(p) - sweepData.minVal) / sweepData.span;
                            const y = 108 - normY * 92;
                            return (
                              <circle
                                key={`${p.nutrient_saturation}-${p.stimulus_amplitude_pa}`}
                                cx={x}
                                cy={y}
                                r="2.4"
                                fill={color}
                                className="cursor-pointer"
                                onClick={() => setSelectedSweepPoint(p)}
                              />
                            );
                          })}
                        </g>
                      );
                    })}
                  </svg>

                  {/* Legend for Glucose Mode */}
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[9px] font-mono text-slate-400">
                    <span className="text-slate-500">I_ext:</span>
                    {sweepData.stimLevels.map((stimPa, idx) => (
                      <span key={stimPa} className="flex items-center gap-1">
                        <span
                          className="w-2 h-2 rounded-full inline-block"
                          style={{ backgroundColor: stimCurveColors[idx % stimCurveColors.length] }}
                        />
                        {stimPa.toFixed(0)}pA
                      </span>
                    ))}
                  </div>
                </>
              )}

              {/* 2D Nutrient x Stimulus Grid Heatmap */}
              <div className="pt-1">
                <div className="text-[9px] font-mono text-slate-400 mb-1">
                  2D Grid (Rows: Stimulus pA • Cols: Nutrient % — click cell to inspect)
                </div>
                <div className="grid gap-0.5 font-mono text-[8.5px]" style={{ gridTemplateColumns: `34px repeat(${sweepData.nutrientLevels.length}, minmax(0, 1fr))` }}>
                  <div className="text-slate-500 text-right pr-1">I \ Glc</div>
                  {sweepData.nutrientLevels.map((g) => (
                    <div key={g} className="text-center text-slate-400">
                      {(g * 100).toFixed(0)}%
                    </div>
                  ))}

                  {sweepData.stimLevels.slice().reverse().map((stimPa) => (
                    <React.Fragment key={stimPa}>
                      <div className="text-right pr-1 text-slate-400 self-center">{stimPa.toFixed(0)}pA</div>
                      {sweepData.nutrientLevels.map((glc) => {
                        const pt = sweepData.pts.find(
                          p => Math.abs(p.nutrient_saturation - glc) < 0.01 && Math.abs(p.stimulus_amplitude_pa - stimPa) < 0.1
                        );
                        if (!pt) return <div key={`${stimPa}-${glc}`} className="h-5 bg-[#161b22]" />;
                        const val = sweepData.getVal(pt);
                        const norm = (val - sweepData.minVal) / sweepData.span;
                        // Low energy = emerald/cyan, high energy = amber/rose
                        const r = Math.round(16 + norm * 225);
                        const gCol = Math.round(185 - norm * 115);
                        const b = Math.round(129 - norm * 65);
                        const isSel = selectedSweepPoint === pt;
                        return (
                          <button
                            key={`${stimPa}-${glc}`}
                            onClick={() => setSelectedSweepPoint(pt)}
                            style={{ backgroundColor: `rgba(${r}, ${gCol}, ${b}, 0.72)` }}
                            className={`h-5 rounded-sm flex items-center justify-center text-white font-bold transition-transform hover:scale-105 ${
                              isSel ? 'ring-1 ring-white' : ''
                            }`}
                            title={`Glc ${(glc * 100).toFixed(0)}%, Stim ${stimPa}pA → ${val.toFixed(2)}`}
                          >
                            {val.toFixed(1)}
                          </button>
                        );
                      })}
                    </React.Fragment>
                  ))}
                </div>
              </div>

              {selectedSweepPoint && (
                <div className="bg-[#111620] border border-cyan-500/40 rounded p-2 font-mono text-[9.5px] grid grid-cols-2 gap-1 text-slate-300">
                  <span>Glc: <strong className="text-emerald-300">{(selectedSweepPoint.nutrient_saturation * 100).toFixed(0)}%</strong></span>
                  <span>Stim: <strong className="text-amber-300">{selectedSweepPoint.stimulus_amplitude_pa.toFixed(0)} pA</strong></span>
                  <span>E_HFY: <strong className="text-cyan-300">{selectedSweepPoint.mean_hfy_energy.toFixed(2)}</strong></span>
                  <span>Goldman θ: <strong className="text-purple-300">{selectedSweepPoint.mean_theta.toFixed(2)}</strong></span>
                  <span>E_rest: <strong className="text-sky-300">{selectedSweepPoint.mean_goldman_mv.toFixed(1)} mV</strong></span>
                  <span>Rate: <strong className="text-emerald-300">{selectedSweepPoint.firing_rate_hz.toFixed(1)} Hz</strong></span>
                </div>
              )}
            </div>
            );
          })()}

          {/* 2. Live Energy Trajectory & Basin of Attraction Landscape */}
          <div className="bg-[#0b0e14] rounded-lg border border-[#212836] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[10px] font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-cyan-400" />
                Energy Trajectory E(t) &amp; Basin of Attraction
              </div>
              <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-950/70 text-emerald-300 border border-emerald-800/60">
                {nodes.length <= 10
                  ? `${(1 << nodes.length) - 1} Active States (No [0…0])`
                  : '512 Sampled Active States'}
              </span>
            </div>

            <div className="bg-[#111620] border border-[#1e2636] rounded p-2 text-[9.5px] text-slate-400 leading-snug space-y-1">
              <div className="text-slate-200 font-semibold">
                How All States &amp; Basins Are Determined:
              </div>
              <p>
                Spikes are binned in <span className="text-cyan-300 font-mono">{hopfieldConfig.bin_window_ms.toFixed(0)} ms</span> windows
                (σ<sub>i</sub> ∈ &#123;0,1&#125;). The trivial all-off state <span className="font-mono text-rose-300">[0,…,0]</span> is
                explicitly excluded, leaving <span className="font-mono text-emerald-300">2<sup>{nodes.length}</sup> − 1 = {nodes.length <= 10 ? (1 << nodes.length) - 1 : '2^N−1'}</span> active states.
                Each state runs asynchronous energy descent (ΔE<sub>HFY</sub> &lt; 0) to its local minimum attractor; <strong>Basin %</strong> is the fraction of active states converging there.
              </p>
            </div>

            {/* Live Trajectory E(t) */}
            {trajectoryPoints.length >= 2 && (() => {
              const all = [...trajectoryPoints, hopfieldResult.optimal_hfy_energy];
              const minE = Math.min(...all) - 0.25;
              const maxE = Math.max(...all) + 0.25;
              const spanE = Math.max(0.5, maxE - minE);
              const optY = 66 - ((hopfieldResult.optimal_hfy_energy - minE) / spanE) * 56;
              const d = trajectoryPoints
                .map((val, idx) => {
                  const x = 8 + (idx / (trajectoryPoints.length - 1)) * 254;
                  const y = 66 - ((val - minE) / spanE) * 56;
                  return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                })
                .join(' ');
              return (
                <svg viewBox="0 0 270 76" className="w-full h-20 bg-[#07090e] rounded border border-[#1a2230]">
                  <line x1="6" y1={optY} x2="264" y2={optY} stroke="#10b981" strokeDasharray="3 3" strokeWidth="1" />
                  <text x="10" y={Math.max(10, optY - 3)} fill="#34d399" fontSize="8" fontFamily="JetBrains Mono, monospace">
                    E* min = {hopfieldResult.optimal_hfy_energy.toFixed(2)}
                  </text>
                  <path d={d} fill="none" stroke="#22d3ee" strokeWidth="1.8" />
                </svg>
              );
            })()}

            {/* Basin of Attraction Landscape */}
            {hopfieldResult.attractors.length > 0 && (() => {
              const nonZeroAttrs = hopfieldResult.attractors.filter(a => a.pattern.some(bit => bit !== 0));
              const basinAttractors = nonZeroAttrs.filter(a => a.basin_fraction > 0);
              const displayAttrs = (basinAttractors.length > 0 ? nonZeroAttrs : hopfieldResult.attractors).slice(0, 8);
              const energies = displayAttrs.map(a => a.hfy_energy);
              const minE = Math.min(...energies);
              const maxE = Math.max(...energies, minE + 0.5);
              const span = Math.max(0.4, maxE - minE);
              const globalAttr = displayAttrs.find(a => a.is_global_minimum) ?? displayAttrs[0];

              return (
                <div className="space-y-1.5">
                  <svg viewBox="0 0 270 96" className="w-full h-24 bg-[#07090e] rounded border border-[#1a2230]">
                    {/* Highlighted global basin of attraction */}
                    <rect x="8" y="8" width="118" height="76" fill="#10b981" fillOpacity="0.10" rx="4" />
                    <text x="14" y="19" fill="#34d399" fontSize="7.5" fontFamily="JetBrains Mono, monospace">
                      Global Basin ({(globalAttr.basin_fraction * 100).toFixed(0)}% of active states)
                    </text>

                    {/* Smooth valley curve across active states */}
                    {displayAttrs.length > 1 ? (
                      <path
                        d={displayAttrs
                          .map((a, idx) => {
                            const x = 26 + (idx / Math.max(1, displayAttrs.length - 1)) * 218;
                            const y = 74 - ((a.hfy_energy - minE) / span) * 44;
                            return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                          })
                          .join(' ')}
                        fill="none"
                        stroke="#64748b"
                        strokeWidth="1.4"
                      />
                    ) : (
                      <path d="M 20 26 Q 135 84 250 26" fill="none" stroke="#64748b" strokeWidth="1.5" />
                    )}

                    {/* Active state markers */}
                    {displayAttrs.map((a, idx) => {
                      const x = displayAttrs.length === 1 ? 135 : 26 + (idx / Math.max(1, displayAttrs.length - 1)) * 218;
                      const y = displayAttrs.length === 1 ? 58 : 74 - ((a.hfy_energy - minE) / span) * 44;
                      return (
                        <g key={a.state_index + '-' + idx}>
                          <circle
                            cx={x}
                            cy={y}
                            r={a.is_global_minimum ? 5.5 : a.basin_fraction > 0 ? 4.2 : 3.0}
                            fill={a.is_global_minimum ? '#34d399' : a.basin_fraction > 0 ? '#38bdf8' : '#64748b'}
                            stroke="#0b0e14"
                            strokeWidth="1.2"
                          />
                          <text
                            x={x}
                            y={y + 13}
                            textAnchor="middle"
                            fill={a.is_global_minimum ? '#34d399' : '#94a3b8'}
                            fontSize="6.5"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            [{a.pattern.join('')}]
                          </text>
                        </g>
                      );
                    })}
                  </svg>

                  <div className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
                    {displayAttrs.map((a, idx) => (
                      <div
                        key={a.state_index + '-' + idx}
                        className={`flex items-center justify-between px-2 py-1 rounded border font-mono text-[9.5px] ${
                          a.is_global_minimum
                            ? 'bg-emerald-950/30 border-emerald-700/60'
                            : 'bg-[#111620] border-[#212836]'
                        }`}
                      >
                        <span className="text-slate-200 flex items-center gap-1.5">
                          <span className="text-cyan-300 font-bold">σ=[{a.pattern.join(',')}]</span>
                          {a.is_global_minimum && (
                            <span className="px-1 py-0.2 rounded bg-emerald-950 text-emerald-300 text-[8.5px] font-bold">
                              MIN E*
                            </span>
                          )}
                        </span>
                        <span className="text-slate-400">
                          {a.basin_fraction > 0 ? `Basin ${(a.basin_fraction * 100).toFixed(0)}%` : 'Transient → E*'}
                        </span>
                        <span className={a.is_global_minimum ? 'text-emerald-400 font-bold' : 'text-slate-300'}>
                          E={a.hfy_energy.toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>

          {/* 3. Hebbian Correlation Matrix (w_ij) Heatmap */}
          {hopfieldResult.node_ids.length > 0 && (
            <div className="bg-[#0b0e14] rounded-lg border border-[#212836] p-2.5 space-y-2">
              <div className="text-[10px] font-bold text-slate-300 uppercase tracking-wider">
                Hebbian Correlation Matrix w_ij = (1/P)∑(2s_i−1)(2s_j−1)
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse font-mono text-[10px]">
                  <thead>
                    <tr>
                      <th className="p-1 text-left text-slate-500 border-b border-[#212836]">i \ j</th>
                      {hopfieldResult.node_ids.map((id) => (
                        <th key={id} className="p-1 text-center text-slate-300 border-b border-[#212836]">
                          #{id}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {hopfieldResult.node_ids.map((rowId, rIdx) => (
                      <tr key={rowId} className="border-b border-[#161b22]">
                        <td className="p-1 font-bold text-slate-300">#{rowId}</td>
                        {hopfieldResult.node_ids.map((colId, cIdx) => {
                          const N = hopfieldResult.node_ids.length;
                          const corr = hopfieldResult.hebbian_matrix[rIdx * N + cIdx] ?? 0;
                          const isSelf = rIdx === cIdx;
                          const alpha = Math.min(0.85, Math.abs(corr) * 0.8);
                          const bg = isSelf
                            ? 'transparent'
                            : corr >= 0
                            ? `rgba(16, 185, 129, ${alpha})`
                            : `rgba(244, 63, 94, ${alpha})`;
                          return (
                            <td key={colId} style={{ backgroundColor: bg }} className="p-1 text-center rounded">
                              {isSelf ? (
                                <span className="text-slate-600">—</span>
                              ) : (
                                <span className={Math.abs(corr) >= 0.4 ? 'text-white font-bold' : 'text-slate-300'}>
                                  {corr >= 0 ? `+${corr.toFixed(2)}` : corr.toFixed(2)}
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
          )}

          {/* 4. Energy-Minimal Synaptic Weight Recommendations */}
          {hopfieldResult.edge_stats.length > 0 && (
            <div className="bg-[#0b0e14] rounded-lg border border-[#212836] p-2.5 space-y-1.5">
              <div className="text-[10px] font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Zap className="w-3 h-3 text-amber-400" />
                Synapse Coupling &amp; HFY Weight Targets
              </div>
              {hopfieldResult.edge_stats.map((es) => (
                <div
                  key={es.edge_id}
                  onClick={() => selectEdge(es.edge_id)}
                  className="p-1.5 rounded bg-[#111620] border border-[#212836] hover:border-cyan-500/50 cursor-pointer font-mono text-[9.5px] flex items-center justify-between"
                >
                  <span className="text-slate-200 font-bold">
                    #{es.source_id} → #{es.target_id}
                  </span>
                  <span className={es.hebbian_correlation >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                    w_ij={es.hebbian_correlation >= 0 ? `+${es.hebbian_correlation.toFixed(2)}` : es.hebbian_correlation.toFixed(2)}
                  </span>
                  <span className="text-cyan-300">
                    {es.current_weight.toFixed(1)} → <strong>{es.recommended_weight.toFixed(1)} pA</strong>
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* 5. Per-Neuron Goldman Resting Potential & Threshold Summary */}
          <div className="bg-[#0b0e14] rounded-lg border border-[#212836] p-2.5 space-y-1.5">
            <div className="text-[10px] font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
              <Compass className="w-3 h-3 text-cyan-400" />
              Per-Neuron Goldman E_rest &amp; Threshold θ_i
            </div>
            {hopfieldResult.node_stats.map((ns) => (
              <div
                key={ns.node_id}
                onClick={() => selectNode(ns.node_id)}
                className="p-1.5 rounded bg-[#111620] border border-[#212836] font-mono text-[9.5px] cursor-pointer hover:border-cyan-500/40 space-y-0.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-slate-200 font-bold">Neuron #{ns.node_id}</span>
                  <span className="text-cyan-300">E_rest: {ns.mean_goldman_mv.toFixed(1)} mV</span>
                  <span className="text-purple-300 font-bold">θ_i: {ns.mean_theta.toFixed(2)}</span>
                </div>
                <div className="flex items-center justify-between text-slate-400 text-[9px]">
                  <span>[Na+]in: {ns.na_in_mm.toFixed(1)} mM</span>
                  <span>[K+]out: {ns.k_out_mm.toFixed(1)} mM</span>
                  <span>Glc: {(ns.mean_glucose * 100).toFixed(0)}%</span>
                  <span>{ns.mean_firing_rate_hz.toFixed(0)} Hz</span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
