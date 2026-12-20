import type {DeviceCredentials} from './types';

const CREDENTIALS_STORAGE_KEY = 'esp32_sim_credentials_v1';
const REGISTRATION_CONFIRMED_KEY = 'esp32_sim_reg_confirmed_v1';

const UPPER_ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const MIXED_ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

const DEVICE_ID_REGEX = /^[A-Z0-9]{8}$/;
const DEVICE_SECRET_REGEX = /^[A-Za-z0-9]{12}$/;

/**
 * Generates an unbiased random string of `length` characters from `alphabet`
 * using `crypto.getRandomValues` with rejection sampling (never Math.random).
 */
function randomStringFromAlphabet(length: number, alphabet: string): string {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Secure random generator (crypto.getRandomValues) is unavailable in this browser.');
  }

  const alphabetLen = alphabet.length;
  const maxValidByte = Math.floor(256 / alphabetLen) * alphabetLen;
  const buffer = new Uint8Array(Math.max(32, length * 2));
  let result = '';

  while (result.length < length) {
    cryptoObj.getRandomValues(buffer);
    for (let i = 0; i < buffer.length && result.length < length; i++) {
      const byte = buffer[i];
      if (byte < maxValidByte) {
        result += alphabet[byte % alphabetLen];
      }
    }
  }

  return result;
}

export function generateCredentials(): DeviceCredentials {
  return {
    deviceId: randomStringFromAlphabet(8, UPPER_ALNUM),
    deviceSecret: randomStringFromAlphabet(12, MIXED_ALNUM),
    createdAt: new Date().toISOString(),
  };
}

export function isValidCredentials(value: unknown): value is DeviceCredentials {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.deviceId === 'string' &&
    DEVICE_ID_REGEX.test(candidate.deviceId) &&
    typeof candidate.deviceSecret === 'string' &&
    DEVICE_SECRET_REGEX.test(candidate.deviceSecret) &&
    typeof candidate.createdAt === 'string'
  );
}

export interface LoadCredentialsResult {
  credentials: DeviceCredentials;
  isNewlyCreated: boolean;
  registrationConfirmed: boolean;
  storageAvailable: boolean;
}

export function loadOrCreateCredentials(): LoadCredentialsResult {
  try {
    const raw = window.localStorage.getItem(CREDENTIALS_STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidCredentials(parsed)) {
        const confirmed = window.localStorage.getItem(REGISTRATION_CONFIRMED_KEY) === 'true';
        return {
          credentials: parsed,
          isNewlyCreated: false,
          registrationConfirmed: confirmed,
          storageAvailable: true,
        };
      }
    }

    const fresh = generateCredentials();
    window.localStorage.setItem(CREDENTIALS_STORAGE_KEY, JSON.stringify(fresh));
    window.localStorage.setItem(REGISTRATION_CONFIRMED_KEY, 'false');
    return {
      credentials: fresh,
      isNewlyCreated: true,
      registrationConfirmed: false,
      storageAvailable: true,
    };
  } catch {
    // Fallback if localStorage is blocked or corrupted; keep secret in memory only.
    return {
      credentials: generateCredentials(),
      isNewlyCreated: true,
      registrationConfirmed: false,
      storageAvailable: false,
    };
  }
}

export function saveRegeneratedCredentials(): DeviceCredentials {
  const fresh = generateCredentials();
  try {
    window.localStorage.setItem(CREDENTIALS_STORAGE_KEY, JSON.stringify(fresh));
    window.localStorage.setItem(REGISTRATION_CONFIRMED_KEY, 'false');
  } catch {
    // Keep going with in-memory credentials if storage is unavailable
  }
  return fresh;
}

export function setRegistrationConfirmedStorage(confirmed: boolean): void {
  try {
    window.localStorage.setItem(REGISTRATION_CONFIRMED_KEY, confirmed ? 'true' : 'false');
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function maskSecret(secret: string): string {
  return '•'.repeat(secret.length || 12);
}
