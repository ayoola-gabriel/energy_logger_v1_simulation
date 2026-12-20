import {Plus, Trash2} from 'lucide-react';
import {useState} from 'react';
import {LOAD_PRESETS} from '../lib/telemetry';
import type {LoadPresetKey, SimulatedLoad} from '../lib/types';

interface LoadControlsProps {
  loads: SimulatedLoad[];
  totalWatts: number;
  activeCount: number;
  onAddPreset: (presetKey: LoadPresetKey, customName?: string) => void;
  onUpdateLoad: (id: string, patch: Partial<SimulatedLoad>) => void;
  onRemoveLoad: (id: string) => void;
}

export function LoadControls({
  loads,
  totalWatts,
  activeCount,
  onAddPreset,
  onUpdateLoad,
  onRemoveLoad,
}: LoadControlsProps) {
  const [selectedPreset, setSelectedPreset] = useState<LoadPresetKey>('custom');
  const [customName, setCustomName] = useState('');

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    onAddPreset(selectedPreset, selectedPreset === 'custom' ? customName : undefined);
    if (selectedPreset === 'custom') {
      setCustomName('');
    }
  };

  return (
    <section id="loads" className="rounded-xl border border-[#E2E7EB] bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[#E2E7EB] pb-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#0F172A]">Simulated Loads</h2>
          <p className="mt-1 text-xs text-[#64748B]">
            Aggregate active power is derived from enabled appliances every second.
          </p>
        </div>
        <div className="text-right font-mono tabular-nums">
          <div className="text-xl font-semibold text-[#0F172A]">
            {totalWatts.toFixed(1)} <span className="text-xs font-normal text-[#64748B]">W</span>
          </div>
          <div className="text-xs text-[#64748B]">
            {activeCount} of {loads.length} active
          </div>
        </div>
      </div>

      {/* Quick preset add controls */}
      <div className="mt-4">
        <div className="mb-2 text-xs font-medium text-[#475569]">Add appliance preset</div>
        <div className="flex flex-wrap gap-1.5">
          {LOAD_PRESETS.filter((p) => p.key !== 'custom').map((preset) => (
            <button
              key={preset.key}
              type="button"
              onClick={() => onAddPreset(preset.key)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E2E7EB] bg-[#F8FAFB] px-3 py-1.5 text-xs font-medium text-[#334155] transition-colors hover:border-[#0F766E]/40 hover:bg-[#F0FDFA] hover:text-[#0F766E] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {preset.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleAdd} className="mt-3 flex flex-col gap-2 sm:flex-row">
          <select
            aria-label="Load preset type"
            value={selectedPreset}
            onChange={(e) => setSelectedPreset(e.target.value as LoadPresetKey)}
            className="min-h-[42px] rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none sm:w-44"
          >
            {LOAD_PRESETS.map((preset) => (
              <option key={preset.key} value={preset.key}>
                {preset.label}
              </option>
            ))}
          </select>
          {selectedPreset === 'custom' && (
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Custom load name (e.g. Ceiling fan)"
              maxLength={40}
              className="min-h-[42px] flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:outline-none"
            />
          )}
          <button
            type="submit"
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1E293B] whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Load
          </button>
        </form>
      </div>

      {/* Active & inactive loads list */}
      <div className="mt-5 divide-y divide-[#E2E7EB] border-t border-[#E2E7EB]">
        {loads.length === 0 ? (
          <div className="py-8 text-center text-sm text-[#64748B]">
            No simulated loads configured. Add a preset above to begin generating active power.
          </div>
        ) : (
          loads.map((load) => (
            <div key={load.id} className="py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={load.enabled}
                    aria-label={`Toggle ${load.name}`}
                    onClick={() =>
                      onUpdateLoad(load.id, {
                        enabled: !load.enabled,
                        currentWatts: !load.enabled
                          ? load.mode === 'fixed'
                            ? load.watts
                            : Math.round((load.minWatts + load.maxWatts) / 2)
                          : 0,
                      })
                    }
                    className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
                      load.enabled ? 'bg-[#0F766E]' : 'bg-[#CBD5E1]'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                        load.enabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>

                  <div className="min-w-0 flex-1">
                    <input
                      type="text"
                      value={load.name}
                      aria-label="Load name"
                      maxLength={40}
                      onChange={(e) => onUpdateLoad(load.id, {name: e.target.value})}
                      className="w-full max-w-[240px] rounded border border-transparent bg-transparent px-1 py-0.5 text-sm font-medium text-[#0F172A] hover:border-[#CBD5E1] focus:border-[#0F766E] focus:bg-white focus:outline-none"
                    />
                    <div className="px-1 text-xs text-[#64748B]">
                      {load.enabled ? 'Enabled' : 'Disabled'}
                      <span aria-hidden="true"> · </span>
                      <span>PF ~{load.basePf.toFixed(2)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-right font-mono tabular-nums">
                    <span
                      className={`text-sm font-semibold ${
                        load.enabled ? 'text-[#0F172A]' : 'text-[#94A3B8]'
                      }`}
                    >
                      {load.enabled ? load.currentWatts.toFixed(1) : '0.0'}
                    </span>
                    <span className="ml-1 text-xs text-[#64748B]">W</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onRemoveLoad(load.id)}
                    aria-label={`Remove ${load.name}`}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#64748B] transition-colors hover:bg-[#FFF1F2] hover:text-[#BE123C]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Mode toggle & wattage controls */}
              <div className="mt-3 flex flex-col gap-3 pl-0 sm:flex-row sm:items-center sm:pl-[60px]">
                <div className="inline-flex rounded-lg bg-[#F1F5F9] p-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateLoad(load.id, {
                        mode: 'fixed',
                        watts: Math.round((load.minWatts + load.maxWatts) / 2) || load.watts,
                      })
                    }
                    className={`min-h-[32px] rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      load.mode === 'fixed'
                        ? 'bg-white text-[#0F172A]'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    Fixed
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateLoad(load.id, {
                        mode: 'range',
                        minWatts: Math.max(0, Math.round(load.watts * 0.85)),
                        maxWatts: Math.max(10, Math.round(load.watts * 1.15)),
                      })
                    }
                    className={`min-h-[32px] rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      load.mode === 'range'
                        ? 'bg-white text-[#0F172A]'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    Range
                  </button>
                </div>

                {load.mode === 'fixed' ? (
                  <div className="flex flex-1 items-center gap-3">
                    <input
                      type="range"
                      min={0}
                      max={Math.max(2500, load.watts)}
                      step={1}
                      value={load.watts}
                      aria-label={`${load.name} wattage`}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value));
                        onUpdateLoad(load.id, {
                          watts: val,
                          currentWatts: load.enabled ? val : 0,
                        });
                      }}
                      className="h-2 flex-1 cursor-pointer accent-[#0F766E]"
                    />
                    <label className="flex items-center gap-1 text-xs text-[#64748B]">
                      <input
                        type="number"
                        min={0}
                        max={10000}
                        step={1}
                        value={load.watts}
                        onChange={(e) => {
                          const val = Math.max(0, Math.min(10000, Number(e.target.value) || 0));
                          onUpdateLoad(load.id, {
                            watts: val,
                            currentWatts: load.enabled ? val : 0,
                          });
                        }}
                        className="w-20 rounded-md border border-[#CBD5E1] px-2 py-1 text-right font-mono text-xs text-[#0F172A] tabular-nums focus:border-[#0F766E] focus:outline-none"
                      />
                      <span>W</span>
                    </label>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569]">
                    <label className="flex items-center gap-1.5">
                      <span>Min</span>
                      <input
                        type="number"
                        min={0}
                        max={10000}
                        step={1}
                        value={load.minWatts}
                        onChange={(e) => {
                          const minVal = Math.max(0, Math.min(10000, Number(e.target.value) || 0));
                          onUpdateLoad(load.id, {
                            minWatts: minVal,
                            maxWatts: Math.max(minVal, load.maxWatts),
                          });
                        }}
                        className="w-20 rounded-md border border-[#CBD5E1] px-2 py-1 text-right font-mono text-xs text-[#0F172A] tabular-nums focus:border-[#0F766E] focus:outline-none"
                      />
                      <span>W</span>
                    </label>
                    <span aria-hidden="true">to</span>
                    <label className="flex items-center gap-1.5">
                      <span>Max</span>
                      <input
                        type="number"
                        min={0}
                        max={10000}
                        step={1}
                        value={load.maxWatts}
                        onChange={(e) => {
                          const maxVal = Math.max(0, Math.min(10000, Number(e.target.value) || 0));
                          onUpdateLoad(load.id, {
                            minWatts: Math.min(load.minWatts, maxVal),
                            maxWatts: maxVal,
                          });
                        }}
                        className="w-20 rounded-md border border-[#CBD5E1] px-2 py-1 text-right font-mono text-xs text-[#0F172A] tabular-nums focus:border-[#0F766E] focus:outline-none"
                      />
                      <span>W</span>
                    </label>
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Combined total footer */}
      <div className="mt-2 flex items-center justify-between border-t border-[#E2E7EB] pt-4 text-sm">
        <span className="font-medium text-[#334155]">Combined active power</span>
        <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
          {totalWatts.toFixed(1)} W ({(totalWatts / 1000).toFixed(3)} kW)
        </span>
      </div>
    </section>
  );
}
