import dotenv from 'dotenv';
import express from 'express';
import type {Request, Response} from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// Load local env files without overriding already-set runtime environment variables.
dotenv.config({path: '.env.local'});
dotenv.config({path: '.env'});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const DEVICE_ID_REGEX = /^[A-Z0-9]{8}$/;
const DEVICE_SECRET_REGEX = /^[A-Za-z0-9]{12}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UTC_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

const ALLOWED_PAYLOAD_KEYS = new Set([
  'id',
  'device_id',
  'timestamp',
  'voltage',
  'current',
  'power',
  'energy',
  'frequency',
  'power_factor',
]);

function looksLikeServiceRoleKey(key: string): boolean {
  if (!key) return false;
  if (key.includes('service_role') || key.startsWith('sb_secret_')) return true;
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const decoded = Buffer.from(padded, 'base64').toString('utf8');
      const payload = JSON.parse(decoded) as Record<string, unknown>;
      if (payload.role === 'service_role') return true;
    } catch {
      return false;
    }
  }
  return false;
}

function getValidatedSupabaseIngestUrl(): {url: string; error?: string} {
  const raw = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  if (!raw) {
    return {url: '', error: 'Server is missing VITE_SUPABASE_URL configuration.'};
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return {url: '', error: 'Configured VITE_SUPABASE_URL is not a valid URL.'};
  }

  // Strictly permit HTTPS Supabase project hosts only (no arbitrary host forwarding).
  if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.supabase.co')) {
    return {
      url: '',
      error: 'Configured Supabase URL must use https:// and a *.supabase.co hostname.',
    };
  }

  return {url: `${parsed.origin}/functions/v1/telemetry-ingest`};
}

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function validatePayloadObject(
  body: unknown,
  headerDeviceId: string
): {valid: true; payload: Record<string, string | number>} | {valid: false; error: string} {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {valid: false, error: 'Payload must be a single JSON object.'};
  }

  const record = body as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== ALLOWED_PAYLOAD_KEYS.size || keys.some((k) => !ALLOWED_PAYLOAD_KEYS.has(k))) {
    return {
      valid: false,
      error:
        'Payload must contain only id, device_id, timestamp, voltage, current, power, energy, frequency, and power_factor.',
    };
  }

  const {id, device_id, timestamp, voltage, current, power, energy, frequency, power_factor} = record;

  if (typeof id !== 'string' || !UUID_REGEX.test(id)) {
    return {valid: false, error: 'Field "id" must be a valid UUID.'};
  }
  if (typeof device_id !== 'string' || !DEVICE_ID_REGEX.test(device_id) || device_id !== headerDeviceId) {
    return {valid: false, error: 'Field "device_id" must match the 8-character x-device-id header.'};
  }
  if (typeof timestamp !== 'string' || !UTC_TIMESTAMP_REGEX.test(timestamp)) {
    return {valid: false, error: 'Field "timestamp" must use UTC YYYY-MM-DDTHH:mm:ss format without a trailing Z.'};
  }
  if (!isFiniteInRange(voltage, 0, 1000)) {
    return {valid: false, error: 'Field "voltage" is out of range.'};
  }
  if (!isFiniteInRange(current, 0, 500)) {
    return {valid: false, error: 'Field "current" is out of range.'};
  }
  if (!isFiniteInRange(power, 0, 500000)) {
    return {valid: false, error: 'Field "power" is out of range.'};
  }
  if (!isFiniteInRange(energy, 0, 10000000)) {
    return {valid: false, error: 'Field "energy" is out of range.'};
  }
  if (!isFiniteInRange(frequency, 0, 100)) {
    return {valid: false, error: 'Field "frequency" is out of range.'};
  }
  if (!isFiniteInRange(power_factor, 0, 1)) {
    return {valid: false, error: 'Field "power_factor" must be between 0 and 1.'};
  }

  return {
    valid: true,
    payload: {
      id,
      device_id,
      timestamp,
      voltage,
      current,
      power,
      energy,
      frequency,
      power_factor,
    },
  };
}

function isSameOriginRequest(req: Request): boolean {
  const originHeader = req.get('origin');
  if (!originHeader) return true;

  const forwardedHost = req.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || req.get('host');
  if (!host) return false;

  try {
    const originHost = new URL(originHeader).host;
    return originHost === host;
  } catch {
    return false;
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({limit: '16kb'}));

  // Same-origin proxy to avoid browser CORS preflight blocks against Supabase telemetry-ingest.
  // Never logs secrets or accepts arbitrary destination URLs.
  app.post('/api/telemetry-ingest', async (req: Request, res: Response) => {
    if (!isSameOriginRequest(req)) {
      res.status(403).json({error: 'Cross-origin requests to this proxy are not permitted.'});
      return;
    }

    const target = getValidatedSupabaseIngestUrl();
    if (!target.url) {
      res.status(500).json({error: target.error ?? 'Supabase URL is not configured on the server.'});
      return;
    }

    const serverAnonKey = (process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '').trim();
    const clientAnonKey = (req.get('apikey') || '').trim();
    const apikey = serverAnonKey || clientAnonKey;

    if (!apikey) {
      res.status(500).json({error: 'Missing public anon/publishable apikey configuration.'});
      return;
    }
    if (looksLikeServiceRoleKey(apikey)) {
      res.status(400).json({
        error: 'Blocked: apikey appears to be a service-role or secret key. Use the public anon/publishable key only.',
      });
      return;
    }

    const deviceId = (req.get('x-device-id') || '').trim();
    const deviceSecret = (req.get('x-device-secret') || '').trim();

    if (!DEVICE_ID_REGEX.test(deviceId)) {
      res.status(400).json({error: 'Invalid x-device-id header: expected 8 uppercase alphanumeric characters.'});
      return;
    }
    if (!DEVICE_SECRET_REGEX.test(deviceSecret)) {
      res.status(400).json({error: 'Invalid x-device-secret header: expected 12 alphanumeric characters.'});
      return;
    }

    const validated = validatePayloadObject(req.body, deviceId);
    if (!validated.valid) {
      res.status(400).json({error: validated.error});
      return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    try {
      const upstream = await fetch(target.url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          apikey,
          'Content-Type': 'application/json',
          'x-device-id': deviceId,
          'x-device-secret': deviceSecret,
        },
        body: JSON.stringify(validated.payload),
      });

      clearTimeout(timeoutId);

      const rawText = await upstream.text();
      const contentType = upstream.headers.get('content-type') || 'application/json; charset=utf-8';
      res.status(upstream.status).type(contentType).send(rawText);
    } catch (error) {
      clearTimeout(timeoutId);
      const isTimeout = error instanceof Error && error.name === 'AbortError';
      res.status(isTimeout ? 504 : 502).json({
        error: isTimeout
          ? 'Upstream telemetry-ingest request timed out after 12s.'
          : 'Unable to reach Supabase telemetry-ingest from the server proxy.',
      });
    }
  });

  if (IS_PRODUCTION) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
        return;
      }
      res.status(404).send('Build output not found.');
    });
  } else {
    // Ensure Vite middleware mode never starts a dangling HMR WebSocket in proxied preview environments.
    if (!process.env.DISABLE_HMR) {
      process.env.DISABLE_HMR = 'true';
    }
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true, hmr: false, ws: false},
      appType: 'spa',
    });

    // Vite 8 still emits transport.connect() in /@vite/client under middlewareMode with ws/hmr disabled.
    // Neutralize only the WebSocket connect call while preserving all style/module client exports.
    app.get('/@vite/client', async (_req: Request, res: Response, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patched = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR WebSocket disabled in middleware mode */'
        );
        res.status(200).type('application/javascript').send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

void startServer();
