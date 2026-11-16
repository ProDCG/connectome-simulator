import React from 'react';
import { useCircuitStore } from '../store/circuitStore';
import { StimulusWaveform } from '../types/circuit';
import { Radio, Power } from 'lucide-react';

export const StimulusPanel: React.FC = () => {
  const { nodes, selectedNodeId, stimuli, setStimulus } = useCircuitStore();

  const selectedNode = nodes.find(n => n.id === selectedNodeId);
  const stim = (selectedNodeId && stimuli[selectedNodeId]) ? stimuli[selectedNodeId] : {
    target_neuron_id: selectedNodeId ?? 1,
    waveform: 'None' as StimulusWaveform,
    amplitude_pa: 20.0,
    frequency_hz: 40.0,
    duty_cycle: 0.5,
    phase_deg: 0.0,
    active: false,
  };

  const handleUpdate = (partial: any) => {
    if (!selectedNodeId) return;
    setStimulus({ ...stim, target_neuron_id: selectedNodeId, ...partial });
  };

  if (!selectedNode) {
    return (
      <div className="p-3 bg-[#111620] border-t border-[#212836] text-xs text-slate-500 text-center">
        Select a neuron above to attach electrical stimulation waveforms.
      </div>
    );
  }

  return (
    <div className="p-3 bg-[#111620] border-t border-[#212836] space-y-3 text-xs select-none">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Radio className="w-4 h-4 text-amber-400" />
          <h3 className="font-bold text-slate-200 uppercase tracking-wider text-[11px]">
            Input Stimulus: Neuron #{selectedNode.id}
          </h3>
        </div>

        {/* Active Enable Switch */}
        <button
          onClick={() => handleUpdate({ active: !stim.active })}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-semibold transition-all ${
            stim.active ? 'bg-emerald-600 text-white shadow-sm' : 'bg-[#161b22] text-slate-400 border border-[#212836]'
          }`}
        >
          <Power className="w-3.5 h-3.5" />
          {stim.active ? 'ACTIVE' : 'MUTED'}
        </button>
      </div>

      {/* Waveform Selector */}
      <div className="grid grid-cols-4 gap-1 bg-[#0b0e14] p-1 rounded-lg border border-[#212836]">
        {(['None', 'DCCurrent', 'PulseTrain', 'PoissonSpikes', 'SineWave'] as StimulusWaveform[]).map((wf) => (
          <button
            key={wf}
            onClick={() => handleUpdate({ waveform: wf, active: wf !== 'None' })}
            className={`py-1 rounded text-[10px] font-mono transition-all ${
              stim.waveform === wf
                ? 'bg-amber-500 text-black font-bold'
                : 'text-slate-400 hover:text-slate-200 hover:bg-[#161b22]'
            }`}
          >
            {wf === 'DCCurrent' ? 'DC' : wf === 'PulseTrain' ? 'Pulse' : wf === 'PoissonSpikes' ? 'Poisson' : wf === 'SineWave' ? 'Sine' : 'Off'}
          </button>
        ))}
      </div>

      {stim.waveform !== 'None' && (
        <div className="grid grid-cols-2 gap-3 pt-1">
          {/* Amplitude */}
          <div>
            <div className="flex justify-between text-[11px] text-slate-400 mb-1">
              <span>Amplitude:</span>
              <span className="font-mono text-amber-300 font-bold">{stim.amplitude_pa.toFixed(1)} pA</span>
            </div>
            <input
              type="range"
              min="0"
              max="60"
              step="1"
              value={stim.amplitude_pa}
              onChange={(e) => handleUpdate({ amplitude_pa: parseFloat(e.target.value) })}
              className="w-full accent-amber-400 cursor-pointer"
            />
          </div>

          {/* Frequency */}
          {stim.waveform !== 'DCCurrent' && (
            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Frequency:</span>
                <span className="font-mono text-amber-300 font-bold">{stim.frequency_hz.toFixed(0)} Hz</span>
              </div>
              <input
                type="range"
                min="5"
                max="200"
                step="5"
                value={stim.frequency_hz}
                onChange={(e) => handleUpdate({ frequency_hz: parseFloat(e.target.value) })}
                className="w-full accent-amber-400 cursor-pointer"
              />
            </div>
          )}

          {/* Duty Cycle */}
          {stim.waveform === 'PulseTrain' && (
            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Duty Cycle:</span>
                <span className="font-mono text-amber-300 font-bold">{(stim.duty_cycle * 100).toFixed(0)}%</span>
              </div>
              <input
                type="range"
                min="0.1"
                max="0.9"
                step="0.05"
                value={stim.duty_cycle}
                onChange={(e) => handleUpdate({ duty_cycle: parseFloat(e.target.value) })}
                className="w-full accent-amber-400 cursor-pointer"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
