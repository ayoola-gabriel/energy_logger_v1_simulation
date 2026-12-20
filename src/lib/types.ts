export interface DeviceCredentials {
  deviceId: string; // Exactly 8 uppercase alphanumeric (A-Z, 0-9)
  deviceSecret: string; // Exactly 12 alphanumeric (A-Z, a-z, 0-9)
  createdAt: string; // ISO timestamp for UI metadata only
}

export type LoadPresetKey =
  | 'bulb'
  | 'mobile_charger'
  | 'laptop_charger'
  | 'air_conditioner'
  | 'pressing_iron'
  | 'television'
  | 'custom';

export type LoadMode = 'fixed' | 'range';

export interface SimulatedLoad {
  id: string;
  preset: LoadPresetKey;
  name: string;
  enabled: boolean;
  mode: LoadMode;
  watts: number; // Used when mode === 'fixed'
  minWatts: number; // Used when mode === 'range'
  maxWatts: number; // Used when mode === 'range'
  basePf: number; // Typical power factor for this load type
  currentWatts: number; // Live simulated output (W)
}

/**
 * Exact JSON payload expected by the existing Supabase `telemetry-ingest` Edge Function.
 * Never add `user_uid` and never wrap in an array.
 */
export interface TelemetryPayload {
  id: string; // Unique UUID
  device_id: string; // 8-character simulator ID
  timestamp: string; // UTC YYYY-MM-DDTHH:mm:ss (no trailing Z)
  voltage: number; // Volts (V)
  current: number; // Amperes (A) derived from P / (V * PF)
  power: number; // Active power (W)
  energy: number; // Accumulated energy (kWh)
  frequency: number; // Hertz (Hz)
  power_factor: number; // 0.00 - 1.00
}

export interface LiveTelemetry {
  voltage: number;
  current: number;
  power: number;
  energy: number;
  frequency: number;
  powerFactor: number;
  activeLoadCount: number;
  updatedAt: Date;
}

export type UploadStatus = 'sent' | 'queued' | 'failed';

export type UploadKind = 'scheduled' | 'test' | 'retry';

export interface UploadResult {
  ok: boolean;
  status: number | null; // HTTP status code, or null for network/CORS/offline
  errorKind: 'none' | 'config' | 'offline' | 'cors_or_network' | 'http' | 'unconfirmed';
  message: string;
  timestamp: string; // Local ISO time of attempt
  payloadId: string;
  kind: UploadKind;
}

export interface TelemetryLogEntry {
  payload: TelemetryPayload;
  status: UploadStatus;
  kind: UploadKind;
  httpStatus: number | null;
  attempts: number;
  lastAttemptAt: string;
  message: string;
}

export type LcdPageId = 'vi' | 'power' | 'grid' | 'loads' | 'status';

export interface SupabaseEnvConfig {
  url: string;
  anonKey: string;
  endpoint: string;
  configured: boolean;
  missingVars: string[];
  hostname: string;
  looksLikeServiceRole: boolean;
}
