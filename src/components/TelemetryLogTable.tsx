import {Check, Copy, RotateCw, Trash2} from 'lucide-react';
import {useState} from 'react';
import type {TelemetryLogEntry} from '../lib/types';

interface TelemetryLogTableProps {
  entries: TelemetryLogEntry[];
  pendingCount: number;
  isUploading: boolean;
  canUpload: boolean;
  onRetryPending: () => void;
  onClearFailed: () => void;
}

export function TelemetryLogTable({
  entries,
  pendingCount,
  isUploading,
  canUpload,
  onRetryPending,
  onClearFailed,
}: TelemetryLogTableProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <section id="uploads" className="rounded-xl border border-[#E2E7EB] bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E7EB] pb-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#0F172A]">Recent Telemetry</h2>
          <p className="mt-1 text-xs text-[#64748B]">
            Simulated rows posted as single JSON objects with UTC timestamps (<span className="font-mono">YYYY-MM-DDTHH:mm:ss</span>). Failed rows retain their UUID for idempotent retry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pendingCount > 0 && (
            <>
              <button
                type="button"
                disabled={!canUpload || isUploading}
                onClick={onRetryPending}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F766E] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0D625B] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RotateCw className={`h-3.5 w-3.5 ${isUploading ? 'animate-spin' : ''}`} aria-hidden="true" />
                Retry pending ({pendingCount})
              </button>
              <button
                type="button"
                onClick={onClearFailed}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#475569] transition-colors hover:bg-[#FFF1F2] hover:text-[#BE123C] whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Clear queue
              </button>
            </>
          )}
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="py-10 text-center text-sm text-[#64748B]">
          No uploads yet. Confirm registration in the main app, then start the simulation or click Send test row.
        </div>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E7EB] text-[#64748B]">
                <th className="py-3 pr-3 font-medium">Row ID</th>
                <th className="py-3 pr-3 font-medium">Timestamp (UTC)</th>
                <th className="py-3 pr-3 text-right font-medium">Power</th>
                <th className="py-3 pr-3 text-right font-medium">V / I</th>
                <th className="py-3 pr-3 text-right font-medium">Energy</th>
                <th className="py-3 pr-3 text-right font-medium">Freq / PF</th>
                <th className="py-3 pr-3 font-medium">Type</th>
                <th className="py-3 font-medium">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {entries.map((entry) => {
                const {payload} = entry;
                const statusClass =
                  entry.status === 'sent'
                    ? 'text-[#0F766E]'
                    : entry.status === 'queued'
                      ? 'text-[#B45309]'
                      : 'text-[#BE123C]';
                const statusLabel =
                  entry.status === 'sent'
                    ? `✓ Sent (${entry.httpStatus ?? 200})`
                    : entry.status === 'queued'
                      ? `▲ Queued (×${entry.attempts})`
                      : `× Failed${entry.httpStatus ? ` (${entry.httpStatus})` : ''}`;

                return (
                  <tr key={payload.id} className="align-top text-[#334155]">
                    <td className="py-3 pr-3 font-mono tabular-nums whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handleCopyId(payload.id)}
                        title={`Copy full UUID: ${payload.id}`}
                        className="inline-flex items-center gap-1 text-[#0F172A] hover:text-[#0F766E]"
                      >
                        <span>{payload.id.slice(0, 8)}</span>
                        {copiedId === payload.id ? (
                          <Check className="h-3 w-3 text-[#0F766E]" />
                        ) : (
                          <Copy className="h-3 w-3 text-[#94A3B8]" />
                        )}
                      </button>
                    </td>
                    <td className="py-3 pr-3 font-mono tabular-nums whitespace-nowrap text-[#0F172A]">
                      {payload.timestamp}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums whitespace-nowrap font-medium text-[#0F172A]">
                      {payload.power.toFixed(1)} W
                    </td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {payload.voltage.toFixed(1)} V / {payload.current.toFixed(3)} A
                    </td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {payload.energy.toFixed(4)} kWh
                    </td>
                    <td className="py-3 pr-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {payload.frequency.toFixed(2)} Hz / {payload.power_factor.toFixed(2)}
                    </td>
                    <td className="py-3 pr-3 capitalize whitespace-nowrap text-[#64748B]">
                      {entry.kind}
                    </td>
                    <td className="py-3">
                      <div className={`font-medium whitespace-nowrap ${statusClass}`}>{statusLabel}</div>
                      <div className="mt-0.5 max-w-[260px] text-[11px] leading-snug text-[#64748B]">
                        {entry.message}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
