import type {
  DeviceCredentials,
  LiveTelemetry,
  LoadPresetKey,
  SimulatedLoad,
  SupabaseEnvConfig,
  TelemetryLogEntry,
  TelemetryPayload,
  UploadKind,
  UploadResult,
} from './types';

export const LOADS_STORAGE_KEY = 'esp32_sim_loads_v1';
export const ENERGY_STORAGE_KEY = 'esp32_sim_energy_kwh_v1';
export const LOG_STORAGE_KEY = 'esp32_sim_telemetry_log_v1';
export const UPLOAD_INTERVAL_SECONDS = 60;
export const MAX_LOG_ENTRIES = 40;

export interface LoadPresetDefinition {
  key: LoadPresetKey;
  label: string;
  mode: 'fixed' | 'range';
  watts: number;
  minWatts: number;
  maxWatts: number;
  basePf: number;
  defaultEnabled: boolean;
}

export const LOAD_PRESETS: LoadPresetDefinition[] = [
  {
    key: 'bulb',
    label: 'Bulb',
    mode: 'fixed',
    watts: 15,
    minWatts: 9,
    maxWatts: 20,
    basePf: 0.96,
    defaultEnabled: true,
  },
  {
    key: 'mobile_charger',
    label: 'Mobile charger',
    mode: 'fixed',
    watts: 18,
    minWatts: 10,
    maxWatts: 30,
    basePf: 0.86,
    defaultEnabled: true,
  },
  {
    key: 'laptop_charger',
    label: 'Laptop charger',
    mode: 'range',
    watts: 55,
    minWatts: 40,
    maxWatts: 75,
    basePf: 0.91,
    defaultEnabled: true,
  },
  {
    key: 'television',
    label: 'Television',
    mode: 'range',
    watts: 105,
    minWatts: 85,
    maxWatts: 125,
    basePf: 0.92,
    defaultEnabled: false,
  },
  {
    key: 'air_conditioner',
    label: 'Air conditioner',
    mode: 'range',
    watts: 1200,
    minWatts: 920,
    maxWatts: 1480,
    basePf: 0.85,
    defaultEnabled: false,
  },
  {
    key: 'pressing_iron',
    label: 'Pressing iron',
    mode: 'range',
    watts: 1100,
    minWatts: 980,
    maxWatts: 1220,
    basePf: 0.99,
    defaultEnabled: false,
  },
  {
    key: 'custom',
    label: 'Custom load',
    mode: 'fixed',
    watts: 60,
    minWatts: 40,
    maxWatts: 100,
    basePf: 0.93,
    defaultEnabled: true,
  },
];

export function generateUniqueId(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  const bytes = new Uint8Array(16);
  cryptoObj.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function createLoadFromPreset(presetKey: LoadPresetKey, customName?: string): SimulatedLoad {
  const preset = LOAD_PRESETS.find((p) => p.key === presetKey) ?? LOAD_PRESETS[LOAD_PRESETS.length - 1];
  const initialWatts =
    preset.mode === 'fixed' ? preset.watts : roundTo(preset.minWatts + (preset.maxWatts - preset.minWatts) * 0.5, 1);
  return {
    id: generateUniqueId(),
    preset: preset.key,
    name: customName?.trim() || preset.label,
    enabled: true,
    mode: preset.mode,
    watts: preset.watts,
    minWatts: preset.minWatts,
    maxWatts: preset.maxWatts,
    basePf: preset.basePf,
    currentWatts: initialWatts,
  };
}

export function createInitialLoads(): SimulatedLoad[] {
  return LOAD_PRESETS.filter((p) => p.key !== 'custom').map((preset) => {
    const initial =
      preset.mode === 'fixed' ? preset.watts : roundTo(preset.minWatts + (preset.maxWatts - preset.minWatts) * 0.5, 1);
    return {
      id: generateUniqueId(),
      preset: preset.key,
      name: preset.label,
      enabled: preset.defaultEnabled,
      mode: preset.mode,
      watts: preset.watts,
      minWatts: preset.minWatts,
      maxWatts: preset.maxWatts,
      basePf: preset.basePf,
      currentWatts: preset.defaultEnabled ? initial : 0,
    };
  });
}

export function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function randomSigned(): number {
  return Math.random() * 2 - 1;
}

/**
 * Formats a Date as UTC `YYYY-MM-DDTHH:mm:ss` WITHOUT a trailing `Z`.
 * Matches the existing `telemetry-ingest` Edge Function timestamp contract.
 */
export function formatUtcTimestamp(date: Date = new Date()): string {
  return date.toISOString().slice(0, 19);
}

/**
 * Steps simulated load wattages smoothly every tick.
 * Fixed loads have tiny realistic ripple (±1.2%); range loads wander smoothly within [minWatts, maxWatts].
 */
export function stepLoads(loads: SimulatedLoad[]): SimulatedLoad[] {
  return loads.map((load) => {
    if (!load.enabled) {
      return load.currentWatts === 0 ? load : {...load, currentWatts: 0};
    }

    if (load.mode === 'fixed') {
      const target = Math.max(0, load.watts);
      const jitter = target > 0 ? target * 0.012 * randomSigned() : 0;
      return {...load, currentWatts: roundTo(Math.max(0, target + jitter), 1)};
    }

    const low = Math.max(0, Math.min(load.minWatts, load.maxWatts));
    const high = Math.max(low, Math.max(load.minWatts, load.maxWatts));
    if (low === high) {
      return {...load, currentWatts: roundTo(low, 1)};
    }

    const span = high - low;
    const baseline =
      load.currentWatts >= low && load.currentWatts <= high
        ? load.currentWatts
        : low + span * 0.5;
    const next = clamp(baseline + span * 0.14 * randomSigned(), low, high);
    return {...load, currentWatts: roundTo(next, 1)};
  });
}

/**
 * Computes physically consistent telemetry from the active load snapshot.
 * Current is always derived directly as: I = P / (V * PF).
 */
export function computeTelemetrySnapshot(
  loads: SimulatedLoad[],
  prev: LiveTelemetry,
  elapsedSeconds: number,
  tickMains: boolean
): LiveTelemetry {
  const activeLoads = loads.filter((l) => l.enabled);
  const rawPower = activeLoads.reduce((sum, l) => sum + Math.max(0, l.currentWatts), 0);
  const power = roundTo(rawPower, 1);

  const voltage = tickMains
    ? roundTo(clamp(prev.voltage + randomSigned() * 0.65 + (230.0 - prev.voltage) * 0.08, 222.0, 238.0), 1)
    : prev.voltage;

  const frequency = tickMains
    ? roundTo(clamp(prev.frequency + randomSigned() * 0.03 + (50.0 - prev.frequency) * 0.14, 49.8, 50.2), 2)
    : prev.frequency;

  let powerFactor = 0.95;
  if (power > 0) {
    const weightedPf =
      activeLoads.reduce((sum, l) => sum + Math.max(0, l.currentWatts) * clamp(l.basePf, 0.7, 1.0), 0) / rawPower;
    const jitter = tickMains ? randomSigned() * 0.01 : 0;
    powerFactor = roundTo(clamp(weightedPf + jitter, 0.7, 1.0), 2);
  }

  // Physically consistent active power relationship: P = V * I * PF  =>  I = P / (V * PF)
  const current = power > 0 && voltage > 0 && powerFactor > 0 ? roundTo(power / (voltage * powerFactor), 3) : 0;

  const safeElapsed = elapsedSeconds > 0 ? Math.min(elapsedSeconds, 10) : 0;
  const energyDeltaKwh = (power / 1000) * (safeElapsed / 3600);
  const energy = prev.energy + energyDeltaKwh;

  return {
    voltage,
    current,
    power,
    energy,
    frequency,
    powerFactor,
    activeLoadCount: activeLoads.length,
    updatedAt: new Date(),
  };
}

/**
 * Builds one JSON object matching the exact Supabase `telemetry-ingest` contract.
 * Re-derives current from rounded voltage, power, and power_factor so every stored row is consistent.
 */
export function buildTelemetryPayload(deviceId: string, live: LiveTelemetry): TelemetryPayload {
  const voltage = roundTo(live.voltage, 1);
  const power = roundTo(live.power, 1);
  const powerFactor = roundTo(clamp(live.powerFactor, 0.7, 1.0), 2);
  const current = power > 0 && voltage > 0 && powerFactor > 0 ? roundTo(power / (voltage * powerFactor), 3) : 0;

  return {
    id: generateUniqueId(),
    device_id: deviceId,
    timestamp: formatUtcTimestamp(new Date()),
    voltage,
    current,
    power,
    energy: roundTo(live.energy, 4),
    frequency: roundTo(live.frequency, 2),
    power_factor: powerFactor,
  };
}

/**
 * Basic client-side sanity check to ensure nobody accidentally puts a service_role JWT
 * inside VITE_SUPABASE_ANON_KEY. Does NOT log or expose the key value.
 */
function checkLooksLikeServiceRoleKey(key: string): boolean {
  if (!key) return false;
  if (key.includes('service_role') || key.startsWith('sb_secret_')) return true;
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const payload = JSON.parse(atob(padded)) as Record<string, unknown>;
      if (payload.role === 'service_role') return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function getSupabaseConfig(): SupabaseEnvConfig {
  const rawUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();
  const missingVars: string[] = [];

  if (!rawUrl) missingVars.push('VITE_SUPABASE_URL');
  if (!rawAnonKey) missingVars.push('VITE_SUPABASE_ANON_KEY');

  let hostname = '';
  if (rawUrl) {
    try {
      hostname = new URL(rawUrl).hostname;
    } catch {
      missingVars.push('VITE_SUPABASE_URL (invalid URL)');
    }
  }

  const looksLikeServiceRole = checkLooksLikeServiceRoleKey(rawAnonKey);
  const endpoint = rawUrl ? `${rawUrl}/functions/v1/telemetry-ingest` : '';

  return {
    url: rawUrl,
    anonKey: rawAnonKey,
    endpoint,
    configured: missingVars.length === 0 && !looksLikeServiceRole,
    missingVars,
    hostname,
    looksLikeServiceRole,
  };
}

export const TELEMETRY_PROXY_PATH = '/api/telemetry-ingest';

/**
 * Sends a single telemetry JSON object to the same-origin `/api/telemetry-ingest` proxy,
 * which forwards it server-to-server to `{VITE_SUPABASE_URL}/functions/v1/telemetry-ingest`
 * so browser CORS preflight checks do not block uploads.
 * Never logs `credentials.deviceSecret` anywhere.
 */
export async function postTelemetryPayload(
  payload: TelemetryPayload,
  credentials: DeviceCredentials,
  config: SupabaseEnvConfig,
  kind: UploadKind
): Promise<UploadResult> {
  const attemptedAt = new Date().toISOString();

  if (config.looksLikeServiceRole) {
    return {
      ok: false,
      status: null,
      errorKind: 'config',
      message: 'Blocked: VITE_SUPABASE_ANON_KEY appears to be a service-role or secret key. Use the public anon/publishable key only.',
      timestamp: attemptedAt,
      payloadId: payload.id,
      kind,
    };
  }

  if (!config.configured) {
    return {
      ok: false,
      status: null,
      errorKind: 'config',
      message: `Missing configuration: ${config.missingVars.join(', ')}. Row retained locally for retry.`,
      timestamp: attemptedAt,
      payloadId: payload.id,
      kind,
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      status: null,
      errorKind: 'offline',
      message: 'Device is offline. Row retained locally and will retry when connectivity returns.',
      timestamp: attemptedAt,
      payloadId: payload.id,
      kind,
    };
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 14000);

  try {
    const response = await fetch(TELEMETRY_PROXY_PATH, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        apikey: config.anonKey,
        'Content-Type': 'application/json',
        'x-device-id': credentials.deviceId,
        'x-device-secret': credentials.deviceSecret,
      },
      body: JSON.stringify(payload),
    });

    window.clearTimeout(timeoutId);

    let detail = '';
    try {
      const text = await response.text();
      if (text) {
        try {
          const parsed = JSON.parse(text) as Record<string, unknown>;
          const candidate = parsed.error ?? parsed.message ?? parsed.status;
          detail = typeof candidate === 'string' ? candidate : text.slice(0, 160);
        } catch {
          detail = text.slice(0, 160);
        }
      }
    } catch {
      detail = '';
    }

    if (response.ok) {
      return {
        ok: true,
        status: response.status,
        errorKind: 'none',
        message: detail || `Accepted (HTTP ${response.status})`,
        timestamp: attemptedAt,
        payloadId: payload.id,
        kind,
      };
    }

    const hint =
      response.status === 401 || response.status === 403
        ? ' Check that this device_id and device_secret are registered and enabled in the main app.'
        : response.status === 404
          ? ' Verify telemetry-ingest is deployed on this Supabase project.'
          : '';

    return {
      ok: false,
      status: response.status,
      errorKind: 'http',
      message: `HTTP ${response.status}${detail ? `: ${detail}` : ''}.${hint}`.trim(),
      timestamp: attemptedAt,
      payloadId: payload.id,
      kind,
    };
  } catch (err) {
    window.clearTimeout(timeoutId);
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    const message = isAbort
      ? 'Request timed out after 14s. Row retained locally for idempotent retry.'
      : 'Network error reaching the local /api/telemetry-ingest proxy. Confirm the server is running and try again.';

    return {
      ok: false,
      status: null,
      errorKind: 'cors_or_network',
      message,
      timestamp: attemptedAt,
      payloadId: payload.id,
      kind,
    };
  }
}

export function loadPersistedLoads(): SimulatedLoad[] {
  try {
    const raw = window.localStorage.getItem(LOADS_STORAGE_KEY);
    if (!raw) return createInitialLoads();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map((item) => ({
        ...item,
        currentWatts: item.enabled ? Number(item.currentWatts || item.watts || 0) : 0,
      })) as SimulatedLoad[];
    }
  } catch {
    // Fallback to default presets
  }
  return createInitialLoads();
}

export function savePersistedLoads(loads: SimulatedLoad[]): void {
  try {
    window.localStorage.setItem(LOADS_STORAGE_KEY, JSON.stringify(loads));
  } catch {
    // Ignore storage errors
  }
}

export function loadPersistedEnergy(): number {
  try {
    const raw = window.localStorage.getItem(ENERGY_STORAGE_KEY);
    const num = raw ? Number(raw) : 0;
    return Number.isFinite(num) && num >= 0 ? num : 0;
  } catch {
    return 0;
  }
}

export function savePersistedEnergy(energyKwh: number): void {
  try {
    window.localStorage.setItem(ENERGY_STORAGE_KEY, String(energyKwh));
  } catch {
    // Ignore storage errors
  }
}

export function loadPersistedLog(): TelemetryLogEntry[] {
  try {
    const raw = window.localStorage.getItem(LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.slice(0, MAX_LOG_ENTRIES) as TelemetryLogEntry[];
    }
  } catch {
    // Ignore malformed history
  }
  return [];
}

export function savePersistedLog(entries: TelemetryLogEntry[]): void {
  try {
    window.localStorage.setItem(LOG_STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_LOG_ENTRIES)));
  } catch {
    // Ignore storage errors
  }
}
