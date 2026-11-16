import React from 'react';
import { ControlBar } from './components/ControlBar';
import { Viewport3D } from './components/Viewport3D';
import { InspectorPanel } from './components/InspectorPanel';
import { StimulusPanel } from './components/StimulusPanel';
import { OutputPanel } from './components/OutputPanel';
import { Oscilloscope } from './components/Oscilloscope';
import { HopfieldPanel } from './components/HopfieldPanel';
import { MotifLibraryPanel } from './components/MotifLibraryPanel';
import { useCircuitStore } from './store/circuitStore';
import { Sliders, Sparkles, Layers } from 'lucide-react';

export const App: React.FC = () => {
  const { activeRightTab, setActiveRightTab } = useCircuitStore();

  return (
    <div className="w-screen h-screen flex flex-col bg-[#07090e] text-slate-100 overflow-hidden font-sans">
      {/* Top Header & Simulation Controls */}
      <ControlBar />

      {/* Main Studio Workspace */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left: 3D Viewport + Bottom Oscilloscope */}
        <div className="flex-1 flex flex-col min-w-0">
          <div className="flex-1 relative">
            <Viewport3D />
          </div>
          <Oscilloscope />
        </div>

        {/* Right Sidebar: Tabbed Inspector, Hopfield / HFY & Motif Library */}
        <div className="w-96 flex flex-col border-l border-[#212836] bg-[#111620] h-full overflow-hidden">
          {/* Sidebar Navigation Tabs */}
          <div className="grid grid-cols-3 bg-[#0b0e14] border-b border-[#212836] p-1 gap-1 select-none">
            <button
              onClick={() => setActiveRightTab('inspector')}
              className={`py-1.5 rounded text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                activeRightTab === 'inspector'
                  ? 'bg-[#161b22] text-cyan-400 border border-[#212836] shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              Inspector
            </button>

            <button
              onClick={() => setActiveRightTab('hopfield')}
              className={`py-1.5 rounded text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                activeRightTab === 'hopfield'
                  ? 'bg-[#161b22] text-emerald-400 border border-[#212836] shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Hopfield / HFY
            </button>

            <button
              onClick={() => setActiveRightTab('motifs')}
              className={`py-1.5 rounded text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                activeRightTab === 'motifs'
                  ? 'bg-[#161b22] text-purple-400 border border-[#212836] shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Motif Library
            </button>
          </div>

          {/* Active Sidebar Tab Content */}
          {activeRightTab === 'inspector' && (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="flex-1 overflow-y-auto">
                <InspectorPanel />
              </div>
              <StimulusPanel />
              <OutputPanel />
            </div>
          )}

          {activeRightTab === 'hopfield' && (
            <div className="flex-1 overflow-y-auto">
              <HopfieldPanel />
            </div>
          )}

          {activeRightTab === 'motifs' && (
            <div className="flex-1 overflow-y-auto">
              <MotifLibraryPanel />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default App;
