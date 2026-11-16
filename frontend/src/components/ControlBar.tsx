import React, { useRef } from 'react';
import { useCircuitStore, CIRCUIT_DEMOS } from '../store/circuitStore';
import { simClient } from '../services/simClient';
import {
  Play, Pause, StepForward, RotateCcw, Trash2,
  MousePointer, PlusCircle, ArrowRight, Download, Upload, Activity, Sparkles, Layers
} from 'lucide-react';

export const ControlBar: React.FC = () => {
  const {
    toolMode, setToolMode,
    isPlaying, togglePlay, step, reset, clearAll,
    simSpeed, setSimSpeed,
    dtMs, setTimestep,
    isConnected,
    latestTelemetry,
    isRunningHopfield,
    runHopfieldAnalysis,
    setActiveRightTab,
    activeDemoId,
    loadPresetDemo,
  } = useCircuitStore();

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleExport = () => {
    simClient.onExport((jsonStr) => {
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `connectome_${Date.now()}.circuit.json`;
      a.click();
      URL.revokeObjectURL(url);
    });
    simClient.exportCircuit();
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) {
        simClient.importCircuit(content);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <header className="h-14 bg-[#111620] border-b border-[#212836] px-4 flex items-center justify-between select-none z-20">
      {/* Brand & Connection Status */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-cyan-500 to-blue-600 flex items-center justify-center shadow-lg shadow-cyan-500/20">
            <Activity className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-wide text-slate-100 flex items-center gap-2">
              NEURO CIRCUIT STUDIO
              <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 bg-cyan-950/80 text-cyan-400 rounded border border-cyan-800/60">
                C++20 CORE
              </span>
            </h1>
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-emerald-400 shadow-sm shadow-emerald-400' : 'bg-rose-500'}`} />
              <span className="font-mono text-[11px]">{isConnected ? simClient.getUrl() : 'Disconnected'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Center: Tool Selector */}
      <div className="flex items-center gap-1 bg-[#0b0e14] p-1 rounded-lg border border-[#212836]">
        <button
          onClick={() => setToolMode('select')}
          className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 transition-colors ${
            toolMode === 'select' ? 'bg-cyan-600 text-white shadow' : 'text-slate-400 hover:text-slate-200 hover:bg-[#161b22]'
          }`}
          title="Select & Inspect elements"
        >
          <MousePointer className="w-3.5 h-3.5" />
          Select
        </button>

        <button
          onClick={() => setToolMode('place_excitatory')}
          className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 transition-colors ${
            toolMode === 'place_excitatory' ? 'bg-blue-600 text-white shadow' : 'text-slate-400 hover:text-slate-200 hover:bg-[#161b22]'
          }`}
          title="Place Excitatory (Glutamatergic) Neuron"
        >
          <PlusCircle className="w-3.5 h-3.5 text-blue-400" />
          + Exc
        </button>

        <button
          onClick={() => setToolMode('place_inhibitory')}
          className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 transition-colors ${
            toolMode === 'place_inhibitory' ? 'bg-rose-600 text-white shadow' : 'text-slate-400 hover:text-slate-200 hover:bg-[#161b22]'
          }`}
          title="Place Inhibitory (GABAergic) Neuron"
        >
          <PlusCircle className="w-3.5 h-3.5 text-rose-400" />
          + Inh
        </button>

        <button
          onClick={() => setToolMode('place_pacemaker')}
          className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 transition-colors ${
            toolMode === 'place_pacemaker' ? 'bg-purple-600 text-white shadow' : 'text-slate-400 hover:text-slate-200 hover:bg-[#161b22]'
          }`}
          title="Place Tonic Pacemaker Neuron"
        >
          <PlusCircle className="w-3.5 h-3.5 text-purple-400" />
          + Tonic
        </button>

        <button
          onClick={() => setToolMode('wire')}
          className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 transition-colors ${
            toolMode === 'wire' ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-slate-200 hover:bg-[#161b22]'
          }`}
          title="Draw Axon Synapse between two neurons"
        >
          <ArrowRight className="w-3.5 h-3.5 text-emerald-400" />
          Wire
        </button>

        <button
          onClick={() => setActiveRightTab('motifs')}
          className="px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 text-slate-300 hover:text-white hover:bg-[#161b22] border-l border-[#212836] ml-1 pl-2.5 transition-colors"
          title="Open Motif Library & Guided Demos"
        >
          <Layers className="w-3.5 h-3.5 text-cyan-400" />
          Motifs
        </button>

        <div className="flex items-center gap-1 border-l border-[#212836] ml-1 pl-2">
          <span className="text-[10px] font-mono text-slate-400 hidden md:inline">Demo:</span>
          <select
            value={activeDemoId}
            onChange={(e) => loadPresetDemo(e.target.value)}
            className="bg-[#161b22] text-cyan-300 text-[11px] font-medium rounded px-2 py-1 border border-[#212836] focus:outline-none cursor-pointer"
            title="Load a guided interactive neural circuit demo"
          >
            {CIRCUIT_DEMOS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.shortLabel}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Right: HFY Energy Action Button, Simulation Controls, Speed, Import/Export */}
      <div className="flex items-center gap-2.5">
        {/* One-Click Hopfield / HFY Energy Analysis */}
        <button
          onClick={() => runHopfieldAnalysis(false)}
          disabled={isRunningHopfield}
          className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-emerald-900/30 transition-all"
          title="Evaluate Goldman thresholds, Hopfield / HFY energy landscape, and Nutrient × Stimulation efficiency"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {isRunningHopfield ? 'Analyzing...' : 'HFY Energy'}
        </button>

        {/* Sim Telemetry Counter & High-Fidelity Sampling Rate */}
        <div className="hidden xl:flex items-center gap-2 bg-[#0b0e14] px-2.5 py-1 rounded border border-[#212836] text-[11px] font-mono text-slate-400">
          <span>T: <span className="text-cyan-400">{latestTelemetry?.time_ms.toFixed(1) ?? '0.0'}ms</span></span>
          <span className="text-slate-600">|</span>
          <span>Spikes: <span className="text-emerald-400">{latestTelemetry?.active_spikes_count ?? 0}</span></span>
          <span className="text-slate-600">|</span>
          <span>E_H: <span className="text-amber-300">{(latestTelemetry?.hopfield_energy ?? 0).toFixed(2)}</span></span>
          <span className="text-slate-600">|</span>
          <div className="flex items-center gap-1">
            <span className="text-slate-400 text-[10px]">Sampling:</span>
            <select
              value={dtMs}
              onChange={(e) => setTimestep(parseFloat(e.target.value))}
              className="bg-[#161b22] text-cyan-300 text-[10px] font-mono rounded px-1.5 py-0.5 border border-[#212836] focus:outline-none cursor-pointer"
              title="Numerical integration sampling rate (higher kHz = higher physical fidelity)"
            >
              <option value="0.05">20 kHz (0.05ms)</option>
              <option value="0.02">50 kHz (0.02ms)</option>
              <option value="0.01">100 kHz (0.01ms - Standard)</option>
              <option value="0.005">200 kHz (0.005ms - Ultra)</option>
            </select>
          </div>
        </div>

        {/* Playback Button Group */}
        <div className="flex items-center gap-1 bg-[#0b0e14] p-1 rounded-lg border border-[#212836]">
          <button
            onClick={togglePlay}
            className={`p-1.5 rounded transition-all ${
              isPlaying ? 'bg-amber-500 text-black hover:bg-amber-400' : 'bg-emerald-600 text-white hover:bg-emerald-500'
            }`}
            title={isPlaying ? 'Pause Simulation' : 'Run Real-time Simulation'}
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
          </button>

          <button
            onClick={() => step(20)}
            className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-[#161b22] rounded transition-colors"
            title="Step forward +1.0ms (20 steps)"
          >
            <StepForward className="w-4 h-4" />
          </button>

          <button
            onClick={reset}
            className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-[#161b22] rounded transition-colors"
            title="Reset simulation state to T=0ms"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            onClick={clearAll}
            className="p-1.5 text-rose-400 hover:text-rose-300 hover:bg-rose-950/40 rounded transition-colors"
            title="Clear all neurons & axons"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>

        {/* Speed Slider */}
        <div className="hidden lg:flex items-center gap-1.5 text-xs text-slate-400">
          <span className="font-mono text-[11px]">{simSpeed.toFixed(1)}x</span>
          <input
            type="range"
            min="0.2"
            max="3.0"
            step="0.1"
            value={simSpeed}
            onChange={(e) => setSimSpeed(parseFloat(e.target.value))}
            className="w-14 accent-cyan-400 cursor-pointer"
            title="Simulation execution speed"
          />
        </div>

        {/* Import/Export */}
        <div className="flex items-center gap-1 border-l border-[#212836] pl-2.5">
          <button
            onClick={handleExport}
            className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-[#161b22] rounded border border-[#212836]"
            title="Export circuit to .circuit.json"
          >
            <Download className="w-4 h-4" />
          </button>
          <button
            onClick={handleImportClick}
            className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-[#161b22] rounded border border-[#212836]"
            title="Import .circuit.json"
          >
            <Upload className="w-4 h-4" />
          </button>
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileChange}
            accept=".json,.circuit.json"
            className="hidden"
          />
        </div>
      </div>
    </header>
  );
};
