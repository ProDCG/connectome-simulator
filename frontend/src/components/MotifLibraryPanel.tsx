import React, { useState } from 'react';
import { useCircuitStore, CIRCUIT_DEMOS } from '../store/circuitStore';
import { MotifCategory } from '../types/circuit';
import { Layers, Plus, BookmarkPlus, Trash2, Sparkles, Tag, Play } from 'lucide-react';

const CATEGORIES: MotifCategory[] = [
  'Feedforward',
  'Inhibition / Gating',
  'Feedback / Oscillator',
  'Logic Gate',
  'Custom',
];

export const MotifLibraryPanel: React.FC = () => {
  const { motifs, nodes, stampMotif, saveCurrentAsMotif, deleteMotif, activeDemoId, loadPresetDemo } = useCircuitStore();

  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<MotifCategory>('Custom');
  const [newDesc, setNewDesc] = useState('');
  const [isSavingOpen, setIsSavingOpen] = useState(false);

  const filteredMotifs =
    selectedCategory === 'ALL'
      ? motifs
      : motifs.filter(m => m.category === selectedCategory);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || nodes.length === 0) return;
    saveCurrentAsMotif(newName, newCategory, newDesc);
    setNewName('');
    setNewDesc('');
    setIsSavingOpen(false);
  };

  return (
    <div className="w-full bg-[#111620] flex flex-col h-full overflow-y-auto select-none p-3.5 space-y-4 text-xs">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#212836] pb-3">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-cyan-400" />
          <div>
            <h2 className="text-xs font-bold text-slate-100 uppercase tracking-wide">
              Motif Library & Catalog
            </h2>
            <p className="text-[10px] text-slate-400">
              Modular weight-agnostic building blocks
            </p>
          </div>
        </div>

        <button
          onClick={() => setIsSavingOpen(!isSavingOpen)}
          disabled={nodes.length === 0}
          className="px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-[11px] flex items-center gap-1 shadow transition-colors disabled:opacity-40"
          title="Save current connectome as a reusable Motif"
        >
          <BookmarkPlus className="w-3.5 h-3.5" />
          Save Motif
        </button>
      </div>

      {/* Save Current Connectome as Motif Drawer */}
      {isSavingOpen && (
        <form
          onSubmit={handleSave}
          className="bg-[#0b0e14] p-3 rounded-lg border border-cyan-500/40 space-y-2.5"
        >
          <div className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider">
            Store Current Connectome ({nodes.length} nodes)
          </div>

          <input
            type="text"
            placeholder="Motif Name (e.g., Disinhibitory Toggle)"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="w-full bg-[#111620] border border-[#212836] rounded px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
            required
          />

          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as MotifCategory)}
            className="w-full bg-[#111620] border border-[#212836] rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <textarea
            placeholder="Functional description & scaling notes..."
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            rows={2}
            className="w-full bg-[#111620] border border-[#212836] rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsSavingOpen(false)}
              className="px-2.5 py-1 rounded bg-[#161b22] text-slate-400 hover:text-slate-200 text-[11px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px]"
            >
              Save to Library
            </button>
          </div>
        </form>
      )}

      {/* Guided Interactive Full-Circuit Demos */}
      <div className="bg-[#0b0e14] border border-cyan-900/50 rounded-lg p-2.5 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-bold text-cyan-300 uppercase tracking-wider">
            Interactive Circuit Demos (Replace &amp; Run)
          </span>
          <span className="text-[9px] font-mono text-slate-500">{CIRCUIT_DEMOS.length} presets</span>
        </div>
        <div className="space-y-1.5">
          {CIRCUIT_DEMOS.map((demo) => {
            const isActive = demo.id === activeDemoId;
            return (
              <div
                key={demo.id}
                className={`p-2 rounded border transition-colors ${
                  isActive
                    ? 'bg-cyan-950/35 border-cyan-500/60'
                    : 'bg-[#111620] border-[#212836] hover:border-cyan-500/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[11px] text-slate-100">{demo.name}</span>
                  <button
                    onClick={() => loadPresetDemo(demo.id)}
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold flex items-center gap-1 shrink-0 transition-colors ${
                      isActive
                        ? 'bg-cyan-600 text-white'
                        : 'bg-emerald-600/90 hover:bg-emerald-500 text-white'
                    }`}
                  >
                    <Play className="w-2.5 h-2.5 fill-current" />
                    {isActive ? 'Reset' : 'Load'}
                  </button>
                </div>
                <p className="text-[10px] text-slate-400 mt-1 leading-snug">{demo.description}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="flex flex-wrap gap-1">
        <button
          onClick={() => setSelectedCategory('ALL')}
          className={`px-2 py-1 rounded text-[10px] font-medium transition-colors ${
            selectedCategory === 'ALL'
              ? 'bg-cyan-600 text-white'
              : 'bg-[#0b0e14] text-slate-400 border border-[#212836] hover:text-slate-200'
          }`}
        >
          All ({motifs.length})
        </button>
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            onClick={() => setSelectedCategory(cat)}
            className={`px-2 py-1 rounded text-[10px] font-medium transition-colors ${
              selectedCategory === cat
                ? 'bg-cyan-600 text-white'
                : 'bg-[#0b0e14] text-slate-400 border border-[#212836] hover:text-slate-200'
            }`}
          >
            {cat.split(' ')[0]}
          </button>
        ))}
      </div>

      {/* Motif Cards List */}
      <div className="space-y-2.5">
        {filteredMotifs.map((motif) => {
          const isCustom = !motif.id.startsWith('motif_');
          return (
            <div
              key={motif.id}
              className="bg-[#0b0e14] border border-[#212836] hover:border-cyan-500/40 rounded-lg p-3 space-y-2 transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-100">{motif.name}</h3>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="inline-flex items-center gap-1 text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-[#161b22] text-cyan-400 border border-[#212836]">
                      <Tag className="w-2.5 h-2.5" />
                      {motif.category}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      {motif.nodes.length}N • {motif.edges.length}E
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    onClick={() => stampMotif(motif)}
                    className="px-2.5 py-1 rounded bg-emerald-600/90 hover:bg-emerald-500 text-white font-semibold text-[10px] flex items-center gap-1 transition-colors"
                    title="Instantiate this motif into the 3D Connectome"
                  >
                    <Plus className="w-3 h-3" />
                    Place
                  </button>
                  {isCustom && (
                    <button
                      onClick={() => deleteMotif(motif.id)}
                      className="p-1 text-rose-400 hover:bg-rose-950/50 rounded transition-colors"
                      title="Delete custom motif"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">{motif.description}</p>

              {/* HFY Energy Summary Badge */}
              {motif.hfy_summary && (
                <div className="flex items-center justify-between pt-1.5 border-t border-[#161b22] font-mono text-[10px]">
                  <span className="text-slate-400 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-emerald-400" />
                    Mean HFY Energy:
                  </span>
                  <span className="text-emerald-400 font-bold">
                    E = {motif.hfy_summary.mean_hfy_energy.toFixed(2)} (Eff:{' '}
                    {(motif.hfy_summary.energy_efficiency * 100).toFixed(0)}%)
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
