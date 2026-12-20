import {Check, Copy, Eye, EyeOff, RefreshCw, ShieldAlert} from 'lucide-react';
import {useState} from 'react';
import {maskSecret} from '../lib/credentials';
import type {DeviceCredentials, SupabaseEnvConfig} from '../lib/types';

interface CredentialsPanelProps {
  credentials: DeviceCredentials;
  storageAvailable: boolean;
  registrationConfirmed: boolean;
  envConfig: SupabaseEnvConfig;
  onRegenerate: () => void;
}

type CopiedTarget = 'id' | 'secret' | 'both' | null;

export function CredentialsPanel({
  credentials,
  storageAvailable,
  registrationConfirmed,
  envConfig,
  onRegenerate,
}: CredentialsPanelProps) {
  const [revealSecret, setRevealSecret] = useState(false);
  const [copied, setCopied] = useState<CopiedTarget>(null);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);

  const handleCopy = async (text: string, target: CopiedTarget) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(target);
      window.setTimeout(() => setCopied((curr) => (curr === target ? null : curr)), 2000);
    } catch {
      // Clipboard API may fail in restricted frames; user can select text directly
    }
  };

  const handleConfirmRegenerate = () => {
    onRegenerate();
    setConfirmRegenerate(false);
    setRevealSecret(true);
  };

  return (
    <section id="credentials" className="rounded-xl border border-[#E2E7EB] bg-white p-5 sm:p-6">
      <div className="border-b border-[#E2E7EB] pb-4">
        <h2 className="text-lg font-semibold tracking-tight text-[#0F172A]">Credentials & Connection</h2>
        <p className="mt-1 text-xs text-[#64748B]">
          Stored locally in this browser using <span className="font-mono">crypto.getRandomValues</span>.
          Never logged or sent anywhere except the <span className="font-mono">x-device-secret</span> header.
        </p>
      </div>

      {!storageAvailable && (
        <div className="mt-4 rounded-lg border border-[#F59E0B]/40 bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
          Local storage is unavailable in this browser context. Credentials will reset on reload and must be registered again before uploading.
        </div>
      )}

      <div className="mt-4 space-y-4">
        {/* Device ID */}
        <div>
          <label className="text-xs font-medium text-[#475569]">Device ID (8 uppercase alphanumeric)</label>
          <div className="mt-1.5 flex items-center gap-2">
            <code className="flex-1 rounded-lg border border-[#E2E7EB] bg-[#F8FAFB] px-3 py-2.5 font-mono text-sm font-semibold tracking-wider text-[#0F172A] tabular-nums select-all">
              {credentials.deviceId}
            </code>
            <button
              type="button"
              onClick={() => void handleCopy(credentials.deviceId, 'id')}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#334155] transition-colors hover:bg-[#F8FAFB] whitespace-nowrap shrink-0"
            >
              {copied === 'id' ? <Check className="h-3.5 w-3.5 text-[#0F766E]" /> : <Copy className="h-3.5 w-3.5" />}
              {copied === 'id' ? 'Copied' : 'Copy ID'}
            </button>
          </div>
        </div>

        {/* Device Secret (masked by default) */}
        <div>
          <label className="text-xs font-medium text-[#475569]">Device Secret (12 alphanumeric · simulator only)</label>
          <div className="mt-1.5 flex items-center gap-2">
            <code className="flex-1 rounded-lg border border-[#E2E7EB] bg-[#F8FAFB] px-3 py-2.5 font-mono text-sm font-semibold tracking-wider text-[#0F172A] select-all">
              {revealSecret ? credentials.deviceSecret : maskSecret(credentials.deviceSecret)}
            </code>
            <button
              type="button"
              onClick={() => setRevealSecret((prev) => !prev)}
              aria-label={revealSecret ? 'Hide device secret' : 'Reveal device secret'}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#334155] transition-colors hover:bg-[#F8FAFB] whitespace-nowrap shrink-0"
            >
              {revealSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {revealSecret ? 'Hide' : 'Reveal'}
            </button>
            <button
              type="button"
              onClick={() => void handleCopy(credentials.deviceSecret, 'secret')}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#334155] transition-colors hover:bg-[#F8FAFB] whitespace-nowrap shrink-0"
            >
              {copied === 'secret' ? (
                <Check className="h-3.5 w-3.5 text-[#0F766E]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied === 'secret' ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        {/* Copy both & regenerate */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() =>
              void handleCopy(
                `device_id: ${credentials.deviceId}\ndevice_secret: ${credentials.deviceSecret}`,
                'both'
              )
            }
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#334155] transition-colors hover:bg-[#F8FAFB] whitespace-nowrap shrink-0"
          >
            {copied === 'both' ? <Check className="h-3.5 w-3.5 text-[#0F766E]" /> : <Copy className="h-3.5 w-3.5" />}
            {copied === 'both' ? 'Copied both values' : 'Copy ID & secret'}
          </button>

          {!confirmRegenerate ? (
            <button
              type="button"
              onClick={() => setConfirmRegenerate(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E2E7EB] bg-transparent px-3 py-2 text-xs font-medium text-[#BE123C] transition-colors hover:bg-[#FFF1F2] whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Regenerate credentials
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleConfirmRegenerate}
                className="inline-flex min-h-[38px] items-center rounded-lg bg-[#BE123C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#9F1239] whitespace-nowrap"
              >
                Confirm reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmRegenerate(false)}
                className="inline-flex min-h-[38px] items-center rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-xs font-medium text-[#475569] hover:bg-[#F8FAFB] whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        {confirmRegenerate && (
          <div className="rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-3 text-xs text-[#9F1239]">
            Generating a new ID and secret will disable telemetry uploads until you register the new credentials manually in the main app.
          </div>
        )}

        {/* Protocol reminder */}
        <div className="rounded-lg border border-[#E2E7EB] bg-[#F8FAFB] p-3 text-xs leading-relaxed text-[#475569]">
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#475569]" aria-hidden="true" />
            <div>
              <strong className="font-medium text-[#0F172A]">Simulator secret notice:</strong> This 12-character secret is strictly for this web simulator. Physical ESP32 BLE provisioning requires a secret of at least 32 characters.
            </div>
          </div>
        </div>

       
      </div>
    </section>
  );
}
