import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  Gauge,
  KeyRound,
  Pause,
  Play,
  RotateCcw,
  Send,
  SlidersHorizontal,
  UploadCloud,
  WifiOff,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {CredentialsPanel} from './components/CredentialsPanel';
import {LcdDisplay} from './components/LcdDisplay';
import {LoadControls} from './components/LoadControls';
import {PWAInstallButton} from './components/PWAInstallButton';
import {PowerSparkline} from './components/PowerSparkline';
import {TelemetryLogTable} from './components/TelemetryLogTable';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import {
  loadOrCreateCredentials,
  saveRegeneratedCredentials,
  setRegistrationConfirmedStorage,
} from './lib/credentials';
import {LCD_PAGES} from './lib/lcd';
import {
  MAX_LOG_ENTRIES,
  UPLOAD_INTERVAL_SECONDS,
  buildTelemetryPayload,
  computeTelemetrySnapshot,
  createLoadFromPreset,
  getSupabaseConfig,
  loadPersistedEnergy,
  loadPersistedLoads,
  loadPersistedLog,
  postTelemetryPayload,
  savePersistedEnergy,
  savePersistedLoads,
  savePersistedLog,
  stepLoads,
} from './lib/telemetry';
import type {
  LcdPageId,
  LiveTelemetry,
  LoadPresetKey,
  SimulatedLoad,
  TelemetryLogEntry,
  UploadKind,
  UploadResult,
} from './lib/types';

type AppPageId = 'dashboard' | 'loads' | 'uploads' | 'credentials';

const VALID_PAGES: AppPageId[] = ['dashboard', 'loads', 'uploads', 'credentials'];

function readPageFromHash(): AppPageId {
  if (typeof window === 'undefined') return 'dashboard';
  const raw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  return VALID_PAGES.includes(raw as AppPageId) ? (raw as AppPageId) : 'dashboard';
}

const NAV_ITEMS: {id: AppPageId; label: string; icon: typeof Gauge}[] = [
  {id: 'dashboard', label: 'Dashboard', icon: Gauge},
  {id: 'loads', label: 'Loads', icon: SlidersHorizontal},
  {id: 'uploads', label: 'Uploads', icon: UploadCloud},
  {id: 'credentials', label: 'Credentials', icon: KeyRound},
];

export default function App() {
  const initialIdentity = useMemo(() => loadOrCreateCredentials(), []);
  const envConfig = useMemo(() => getSupabaseConfig(), []);
  const isOnline = useOnlineStatus();

  const [activePage, setActivePage] = useState<AppPageId>(() => readPageFromHash());

  const [credentials, setCredentials] = useState(initialIdentity.credentials);
  const [storageAvailable] = useState(initialIdentity.storageAvailable);
  const [registrationConfirmed, setRegistrationConfirmed] = useState(
    initialIdentity.registrationConfirmed
  );
  const [showNewCredentialNotice, setShowNewCredentialNotice] = useState(
    initialIdentity.isNewlyCreated || !initialIdentity.registrationConfirmed
  );
  const [copiedBanner, setCopiedBanner] = useState<'id' | 'secret' | null>(null);
  const [noticeReason, setNoticeReason] = useState<'created' | 'regenerated'>('created');

  const [loads, setLoads] = useState<SimulatedLoad[]>(() => loadPersistedLoads());
  const [live, setLive] = useState<LiveTelemetry>(() => {
    const initialLoads = loadPersistedLoads();
    const initialEnergy = loadPersistedEnergy();
    const base: LiveTelemetry = {
      voltage: 230.0,
      current: 0,
      power: 0,
      energy: initialEnergy,
      frequency: 50.0,
      powerFactor: 0.95,
      activeLoadCount: 0,
      updatedAt: new Date(),
    };
    return computeTelemetrySnapshot(initialLoads, base, 0, false);
  });
  const [powerHistory, setPowerHistory] = useState<number[]>(() => [live.power]);

  const [isRunning, setIsRunning] = useState(false);
  const [secondsUntilUpload, setSecondsUntilUpload] = useState(UPLOAD_INTERVAL_SECONDS);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const [lcdPage, setLcdPage] = useState<LcdPageId>('vi');
  const [lcdAutoRotate, setLcdAutoRotate] = useState(true);
  const [lcdBacklightOn, setLcdBacklightOn] = useState(true);

  const [logEntries, setLogEntries] = useState<TelemetryLogEntry[]>(() => loadPersistedLog());
  const [isUploading, setIsUploading] = useState(false);
  const [lastResult, setLastResult] = useState<UploadResult | null>(null);
  const [lastSuccessAt, setLastSuccessAt] = useState<string | null>(() => {
    const saved = loadPersistedLog().find((item) => item.status === 'sent');
    return saved ? saved.lastAttemptAt : null;
  });

  // Mutable refs for accurate timer ticks without stale closures
  const loadsRef = useRef(loads);
  const liveRef = useRef(live);
  const credentialsRef = useRef(credentials);
  const registrationRef = useRef(registrationConfirmed);
  const logRef = useRef(logEntries);
  const isUploadingRef = useRef(false);
  const lastTickTimeRef = useRef<number>(Date.now());
  const energySaveCounterRef = useRef(0);

  loadsRef.current = loads;
  liveRef.current = live;
  credentialsRef.current = credentials;
  registrationRef.current = registrationConfirmed;
  logRef.current = logEntries;

  // Persist loads and log entries whenever they change
  useEffect(() => {
    savePersistedLoads(loads);
  }, [loads]);

  useEffect(() => {
    savePersistedLog(logEntries);
  }, [logEntries]);

  // Recompute telemetry immediately when loads change while paused or running
  const syncLiveFromLoads = useCallback((nextLoads: SimulatedLoad[]) => {
    setLive((prev) => {
      const updated = computeTelemetrySnapshot(nextLoads, prev, 0, false);
      liveRef.current = updated;
      return updated;
    });
  }, []);

  const performUpload = useCallback(
    async (kind: UploadKind, existingEntry?: TelemetryLogEntry) => {
      if (isUploadingRef.current) return;

      if (!registrationRef.current) {
        setLastResult({
          ok: false,
          status: null,
          errorKind: 'unconfirmed',
          message: 'Uploads disabled. Register this simulator in the main app and confirm registration first.',
          timestamp: new Date().toISOString(),
          payloadId: existingEntry?.payload.id ?? '',
          kind,
        });
        return;
      }

      isUploadingRef.current = true;
      setIsUploading(true);

      const payload = existingEntry
        ? existingEntry.payload
        : buildTelemetryPayload(credentialsRef.current.deviceId, liveRef.current);

      const result = await postTelemetryPayload(
        payload,
        credentialsRef.current,
        envConfig,
        existingEntry ? 'retry' : kind
      );

      setLastResult(result);
      if (result.ok) {
        setLastSuccessAt(result.timestamp);
      }

      const nextStatus = result.ok ? 'sent' : 'queued';

      setLogEntries((prev) => {
        const idx = prev.findIndex((item) => item.payload.id === payload.id);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = {
            ...updated[idx],
            status: nextStatus,
            httpStatus: result.status,
            attempts: updated[idx].attempts + 1,
            lastAttemptAt: result.timestamp,
            message: result.message,
          };
          return updated;
        }
        const entry: TelemetryLogEntry = {
          payload,
          status: nextStatus,
          kind,
          httpStatus: result.status,
          attempts: 1,
          lastAttemptAt: result.timestamp,
          message: result.message,
        };
        return [entry, ...prev].slice(0, MAX_LOG_ENTRIES);
      });

      isUploadingRef.current = false;
      setIsUploading(false);
    },
    [envConfig]
  );

  const retryPendingRows = useCallback(async () => {
    if (!registrationRef.current || !envConfig.configured || isUploadingRef.current) return;
    const queued = [...logRef.current].filter((e) => e.status === 'queued').reverse();
    for (const item of queued) {
      await performUpload('retry', item);
    }
  }, [envConfig.configured, performUpload]);

  // 1-second simulation loop (updates live telemetry + countdown to 60s upload)
  useEffect(() => {
    if (!isRunning) return;
    lastTickTimeRef.current = Date.now();

    const interval = window.setInterval(() => {
      const now = Date.now();
      const dtSeconds = Math.max(0.25, Math.min((now - lastTickTimeRef.current) / 1000, 5));
      lastTickTimeRef.current = now;

      const steppedLoads = stepLoads(loadsRef.current);
      loadsRef.current = steppedLoads;
      setLoads(steppedLoads);

      const nextLive = computeTelemetrySnapshot(steppedLoads, liveRef.current, dtSeconds, true);
      liveRef.current = nextLive;
      setLive(nextLive);

      setPowerHistory((prev) => [...prev.slice(-59), nextLive.power]);
      setElapsedSeconds((prev) => prev + 1);

      energySaveCounterRef.current += 1;
      if (energySaveCounterRef.current >= 5) {
        energySaveCounterRef.current = 0;
        savePersistedEnergy(nextLive.energy);
      }

      setSecondsUntilUpload((prev) => {
        if (prev <= 1) {
          if (registrationRef.current) {
            void (async () => {
              // Retry oldest pending row first so retries stay idempotent before sending new row
              const pending = logRef.current.filter((e) => e.status === 'queued');
              if (pending.length > 0 && envConfig.configured && navigator.onLine) {
                await performUpload('retry', pending[pending.length - 1]);
              }
              await performUpload('scheduled');
            })();
          }
          return UPLOAD_INTERVAL_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [envConfig.configured, isRunning, performUpload]);

  // LCD page auto-rotation every 4 seconds
  useEffect(() => {
    if (!lcdAutoRotate) return;
    const timer = window.setInterval(() => {
      setLcdPage((prev) => {
        const idx = LCD_PAGES.findIndex((p) => p.id === prev);
        return LCD_PAGES[(idx + 1) % LCD_PAGES.length].id;
      });
    }, 4000);
    return () => window.clearInterval(timer);
  }, [lcdAutoRotate]);

  // Automatically attempt queued rows when connectivity returns
  useEffect(() => {
    if (isOnline && registrationConfirmed && envConfig.configured) {
      const hasPending = logRef.current.some((e) => e.status === 'queued');
      if (hasPending) {
        void retryPendingRows();
      }
    }
  }, [envConfig.configured, isOnline, registrationConfirmed, retryPendingRows]);

  const handleToggleRegistration = (checked: boolean) => {
    setRegistrationConfirmed(checked);
    setRegistrationConfirmedStorage(checked);
    if (checked) {
      setShowNewCredentialNotice(false);
    }
  };

  const navigateTo = useCallback((page: AppPageId) => {
    setActivePage(page);
    if (typeof window !== 'undefined' && window.location.hash !== `#${page}`) {
      window.location.hash = page;
    }
    window.scrollTo({top: 0, behavior: 'auto'});
  }, []);

  useEffect(() => {
    const handleHashChange = () => {
      setActivePage(readPageFromHash());
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const handleRegenerateCredentials = () => {
    const fresh = saveRegeneratedCredentials();
    setCredentials(fresh);
    setRegistrationConfirmed(false);
    setNoticeReason('regenerated');
    setShowNewCredentialNotice(true);
    setLastResult(null);
    setLastSuccessAt(null);
    setSecondsUntilUpload(UPLOAD_INTERVAL_SECONDS);
  };

  const handleCopyBanner = async (text: string, target: 'id' | 'secret') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBanner(target);
      window.setTimeout(() => setCopiedBanner((curr) => (curr === target ? null : curr)), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleStart = () => {
    lastTickTimeRef.current = Date.now();
    setIsRunning(true);
  };

  const handlePause = () => {
    savePersistedEnergy(liveRef.current.energy);
    setIsRunning(false);
  };

  const handleReset = () => {
    setIsRunning(false);
    setElapsedSeconds(0);
    setSecondsUntilUpload(UPLOAD_INTERVAL_SECONDS);
    savePersistedEnergy(0);
    const resetBase: LiveTelemetry = {
      voltage: 230.0,
      current: 0,
      power: 0,
      energy: 0,
      frequency: 50.0,
      powerFactor: 0.95,
      activeLoadCount: 0,
      updatedAt: new Date(),
    };
    const nextLive = computeTelemetrySnapshot(loadsRef.current, resetBase, 0, false);
    liveRef.current = nextLive;
    setLive(nextLive);
    setPowerHistory([nextLive.power]);
  };

  const handleAddPreset = (presetKey: LoadPresetKey, customName?: string) => {
    const newLoad = createLoadFromPreset(presetKey, customName);
    const nextLoads = [...loadsRef.current, newLoad];
    loadsRef.current = nextLoads;
    setLoads(nextLoads);
    syncLiveFromLoads(nextLoads);
  };

  const handleUpdateLoad = (id: string, patch: Partial<SimulatedLoad>) => {
    const nextLoads = loadsRef.current.map((item) => (item.id === id ? {...item, ...patch} : item));
    loadsRef.current = nextLoads;
    setLoads(nextLoads);
    syncLiveFromLoads(nextLoads);
  };

  const handleRemoveLoad = (id: string) => {
    const nextLoads = loadsRef.current.filter((item) => item.id !== id);
    loadsRef.current = nextLoads;
    setLoads(nextLoads);
    syncLiveFromLoads(nextLoads);
  };

  const handleClearFailed = () => {
    setLogEntries((prev) => prev.filter((item) => item.status !== 'queued'));
  };

  const pendingCount = useMemo(
    () => logEntries.filter((item) => item.status === 'queued').length,
    [logEntries]
  );

  const formatDuration = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    if (hrs > 0) {
      return `${hrs}h ${String(remMins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
    }
    return `${String(remMins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const pageHeading: Record<AppPageId, {title: string; description: string}> = {
    dashboard: {
      title: 'Energy Meter Simulator',
      description:
        'All readings are simulated locally on your browser and posted every 60 seconds via the host network.',
    },
    loads: {
      title: 'Simulated Loads',
      description:
        'Add, toggle, or adjust appliances to drive simulated active power and derived current in real time.',
    },
    uploads: {
      title: 'Telemetry Uploads',
      description:
        'Inspect upload status, trigger a test row, and manage queued rows awaiting retry.',
    },
    credentials: {
      title: 'Device Credentials',
      description:
        'Reveal, copy, or regenerate the simulator ID and secret used by the main app manual registration flow.',
    },
  };

  const lastResultBadge = lastResult
    ? lastResult.status !== null
      ? `HTTP ${lastResult.status}`
      : lastResult.errorKind === 'offline'
        ? 'OFFLINE'
        : lastResult.errorKind === 'config'
          ? 'CONFIG'
          : lastResult.errorKind === 'unconfirmed'
            ? 'BLOCKED'
            : 'NETWORK / CORS'
    : null;

  return (
    <div className="min-h-screen bg-[#F5F7F8] text-[#0F172A]">
      {/* Strict 3-zone top bar */}
      <header className="sticky top-0 z-30 border-b border-[#E2E7EB] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-4 py-3 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => navigateTo('dashboard')}
            className="text-base font-semibold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0"
          >
            ESP32 Meter Sim
          </button>

          <nav className="hidden items-center gap-6 text-sm font-medium md:flex" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => {
              const isActive = activePage === item.id;
              const label =
                item.id === 'uploads' && pendingCount > 0
                  ? `${item.label} (${pendingCount})`
                  : item.label;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative py-1 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'text-[#0F172A] after:absolute after:right-0 after:bottom-0 after:left-0 after:h-[2px] after:bg-[#0F766E]'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <PWAInstallButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 pt-6 pb-24 sm:px-6 sm:pt-8 md:pb-10 lg:px-8">
        {/* Page title & quiet unboxed state line */}
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A] sm:text-3xl">
              {pageHeading[activePage].title}
            </h1>
            <p className="mt-1 text-sm text-[#475569]">
              {pageHeading[activePage].description}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#64748B]">
            <span className="font-mono font-medium text-[#0F172A] tabular-nums">
              ID {credentials.deviceId}
            </span>
            <span aria-hidden="true">·</span>
            <span className={isRunning ? 'font-medium text-[#0F766E]' : 'text-[#475569]'}>
              {isRunning ? '● Running' : 'Paused'}
            </span>
            <span aria-hidden="true">·</span>
            <span className={registrationConfirmed ? 'text-[#0F766E]' : 'text-[#B45309]'}>
              {registrationConfirmed ? 'Registration confirmed' : 'Awaiting registration'}
            </span>
          </div>
        </div>

        {/* Offline banner (shown across all pages) */}
        {!isOnline && (
          <div
            role="status"
            className="flex items-center gap-3 rounded-xl border border-[#FCD34D] bg-[#FFFBEB] px-4 py-3 text-sm text-[#92400E]"
          >
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              You are offline. Simulation continues locally and any failed uploads remain queued for retry once connectivity returns.
            </span>
          </div>
        )}

        {/* First-creation or post-regeneration onboarding banner */}
        {showNewCredentialNotice && (activePage === 'dashboard' || activePage === 'credentials') && (
          <section
            aria-label="New simulator credentials"
            className="rounded-xl border border-[#99F6E4] bg-[#F0FDFA] p-5"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-[#115E59]">
                  {noticeReason === 'regenerated'
                    ? 'New credentials generated — register before uploading'
                    : 'Register this simulator in the main app'}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#134E4A]">
                  {noticeReason === 'regenerated'
                    ? 'Your previous credentials were replaced. Add the new device ID and secret manually in the main app using its manual registration flow before re-enabling uploads.'
                    : 'This simulator does not sign in or register itself. Copy the generated ID and secret below, add them manually in the main app, then confirm registration.'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Dismiss credential banner"
                onClick={() => setShowNewCredentialNotice(false)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#0F766E] hover:bg-[#CCFBF1]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#CCFBF1] bg-white px-3 py-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-[#64748B]">device_id</div>
                  <div className="truncate font-mono text-sm font-semibold text-[#0F172A] select-all">
                    {credentials.deviceId}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyBanner(credentials.deviceId, 'id')}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-[#CBD5E1] px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#F8FAFB] shrink-0"
                >
                  {copiedBanner === 'id' ? <Check className="h-3.5 w-3.5 text-[#0F766E]" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedBanner === 'id' ? 'Copied' : 'Copy'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#CCFBF1] bg-white px-3 py-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-[#64748B]">device_secret</div>
                  <div className="truncate font-mono text-sm font-semibold text-[#0F172A] select-all">
                    {credentials.deviceSecret}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyBanner(credentials.deviceSecret, 'secret')}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-[#CBD5E1] px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#F8FAFB] shrink-0"
                >
                  {copiedBanner === 'secret' ? <Check className="h-3.5 w-3.5 text-[#0F766E]" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedBanner === 'secret' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          </section>
        )}

        {/* PAGE: DASHBOARD */}
        {activePage === 'dashboard' && (
          <div className="grid gap-6 lg:grid-cols-12 lg:items-stretch">
            <section className="flex flex-col justify-between gap-5 rounded-xl border border-[#E2E7EB] bg-white p-5 sm:p-6 lg:col-span-7">
              <LcdDisplay
                page={lcdPage}
                onSelectPage={(nextPage) => {
                  setLcdPage(nextPage);
                  setLcdAutoRotate(false);
                }}
                autoRotate={lcdAutoRotate}
                onToggleAutoRotate={() => setLcdAutoRotate((prev) => !prev)}
                backlightOn={lcdBacklightOn}
                onToggleBacklight={() => setLcdBacklightOn((prev) => !prev)}
                live={live}
                isRunning={isRunning}
                registrationConfirmed={registrationConfirmed}
              />

              {/* Simulation controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-y border-[#E2E7EB] py-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  {!isRunning ? (
                    <button
                      type="button"
                      onClick={handleStart}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0D625B] whitespace-nowrap shrink-0"
                    >
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      Start
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handlePause}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1E293B] whitespace-nowrap shrink-0"
                    >
                      <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                      Pause
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleReset}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-medium text-[#334155] transition-colors hover:bg-[#F8FAFB] whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Reset
                  </button>
                </div>

                <div className="flex items-center gap-3 text-xs text-[#64748B] font-mono tabular-nums">
                  <span>Runtime {formatDuration(elapsedSeconds)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Next upload {isRunning ? `${secondsUntilUpload}s` : 'paused'}</span>
                </div>
              </div>

              {/* 6 crisp live telemetry metrics */}
              <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
                <div>
                  <div className="text-xs text-[#64748B]">Voltage (simulated)</div>
                  <div className="mt-1 font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
                    {live.voltage.toFixed(1)}
                    <span className="ml-1 text-xs font-normal text-[#64748B]">V</span>
                  </div>
                </div>

                <div>
                  <div className="text-xs text-[#64748B]">Current (derived)</div>
                  <div className="mt-1 font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
                    {live.current.toFixed(3)}
                    <span className="ml-1 text-xs font-normal text-[#64748B]">A</span>
                  </div>
                </div>

                <div>
                  <div className="text-xs text-[#64748B]">Active power</div>
                  <div className="mt-1 font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
                    {live.power.toFixed(1)}
                    <span className="ml-1 text-xs font-normal text-[#64748B]">W</span>
                  </div>
                </div>

                <div>
                  <div className="text-xs text-[#64748B]">Energy (accumulated)</div>
                  <div className="mt-1 font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
                    {live.energy.toFixed(4)}
                    <span className="ml-1 text-xs font-normal text-[#64748B]">kWh</span>
                  </div>
                </div>

                <div>
                  <div className="text-xs text-[#64748B]">Frequency</div>
                  <div className="mt-1 font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
                    {live.frequency.toFixed(2)}
                    <span className="ml-1 text-xs font-normal text-[#64748B]">Hz</span>
                  </div>
                </div>

                <div>
                  <div className="text-xs text-[#64748B]">Power factor</div>
                  <div className="mt-1 font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
                    {live.powerFactor.toFixed(2)}
                  </div>
                </div>
              </div>

              {/* <PowerSparkline samples={powerHistory} /> */}
            </section>

            {/* <section className="flex flex-col justify-between gap-5 rounded-xl border border-[#E2E7EB] bg-white p-5 sm:p-6 lg:col-span-5">
              <div className="space-y-5">
                <div className="border-b border-[#E2E7EB] pb-4">
                  <h2 className="text-lg font-semibold tracking-tight text-[#0F172A]">
                    Registration & Upload
                  </h2>
                  <p className="mt-1 text-xs text-[#64748B]">
                    Telemetry uploads stay disabled until you confirm this simulator ID and secret are registered in the main app.
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E7EB] bg-[#F8FAFB] px-3.5 py-3">
                  <div>
                    <div className="text-[11px] text-[#64748B]">Simulator device ID</div>
                    <div className="font-mono text-base font-semibold tracking-wider text-[#0F172A] tabular-nums">
                      {credentials.deviceId}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigateTo('credentials')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
                  >
                    View secret
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg border border-[#CBD5E1] bg-white p-3.5 transition-colors hover:bg-[#F8FAFB]">
                  <input
                    type="checkbox"
                    checked={registrationConfirmed}
                    onChange={(e) => handleToggleRegistration(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-[#94A3B8] accent-[#0F766E]"
                  />
                  <div>
                    <div className="text-sm font-medium text-[#0F172A]">
                      Registered in main app
                    </div>
                    <div className="mt-0.5 text-xs text-[#64748B]">
                      I have added this ID and secret via the main app’s <span className="font-mono">register_device</span> flow.
                    </div>
                  </div>
                </label>

                {!envConfig.configured && (
                  <div className="rounded-lg border border-[#FCD34D] bg-[#FFFBEB] p-3 text-xs leading-relaxed text-[#92400E]">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <div>
                        {envConfig.looksLikeServiceRole ? (
                          <>
                            <strong className="font-semibold">Unsafe key detected:</strong>{' '}
                            <span className="font-mono">VITE_SUPABASE_ANON_KEY</span> appears to be a service-role or secret key. Uploads are blocked.
                          </>
                        ) : (
                          <>
                            <strong className="font-semibold">Missing Supabase config:</strong> Set{' '}
                            <span className="font-mono">{envConfig.missingVars.join(', ')}</span> in your environment before uploading. Test rows will be queued locally for retry.
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  disabled={!registrationConfirmed || isUploading}
                  onClick={() => void performUpload('test')}
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0D625B] disabled:cursor-not-allowed disabled:bg-[#CBD5E1] disabled:text-[#475569]"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  {isUploading ? 'Sending telemetry…' : 'Send test row'}
                </button>
              </div>

              <div className="space-y-3 border-t border-[#E2E7EB] pt-4 text-xs">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[#64748B]">Last successful upload</span>
                  <span className="font-mono tabular-nums text-[#0F172A]">
                    {lastSuccessAt ? new Date(lastSuccessAt).toLocaleString() : 'None yet'}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[#64748B]">Active loads</span>
                  <span className="font-mono tabular-nums text-[#0F172A]">
                    {live.activeLoadCount} of {loads.length} ON
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[#64748B]">Pending retry queue</span>
                  <span
                    className={`font-mono tabular-nums font-medium ${
                      pendingCount > 0 ? 'text-[#B45309]' : 'text-[#0F172A]'
                    }`}
                  >
                    {pendingCount} {pendingCount === 1 ? 'row' : 'rows'}
                  </span>
                </div>

                <div className="rounded-lg border border-[#E2E7EB] bg-[#F8FAFB] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[#475569]">Last HTTP result</span>
                    {lastResultBadge && (
                      <span
                        className={`font-mono font-semibold ${
                          lastResult?.ok ? 'text-[#0F766E]' : 'text-[#BE123C]'
                        }`}
                      >
                        {lastResultBadge}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                    {lastResult
                      ? lastResult.message
                      : 'No telemetry upload attempted during this session.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => navigateTo('loads')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline"
                  >
                    Manage loads
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateTo('uploads')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline"
                  >
                    View upload history
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </section> */}
          </div>
        )}

        {/* PAGE: LOADS */}
        {activePage === 'loads' && (
          <div className="space-y-6">
            <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2E7EB] bg-white px-5 py-4 sm:px-6">
              <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
                <div>
                  <div className="text-xs text-[#64748B]">Active power</div>
                  <div className="font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
                    {live.power.toFixed(1)}
                    <span className="ml-1 text-xs font-normal text-[#64748B]">W</span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#64748B]">Derived current</div>
                  <div className="font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
                    {live.current.toFixed(3)}
                    <span className="ml-1 text-xs font-normal text-[#64748B]">A</span>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#64748B]">Voltage / PF</div>
                  <div className="font-mono text-base font-medium text-[#0F172A] tabular-nums">
                    {live.voltage.toFixed(1)} V · {live.powerFactor.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {!isRunning ? (
                  <button
                    type="button"
                    onClick={handleStart}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0D625B] whitespace-nowrap shrink-0"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    Start
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handlePause}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1E293B] whitespace-nowrap shrink-0"
                  >
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                    Pause
                  </button>
                )}
              </div>
            </section>

            <LoadControls
              loads={loads}
              totalWatts={live.power}
              activeCount={live.activeLoadCount}
              onAddPreset={handleAddPreset}
              onUpdateLoad={handleUpdateLoad}
              onRemoveLoad={handleRemoveLoad}
            />
          </div>
        )}

        {/* PAGE: UPLOADS */}
        {activePage === 'uploads' && (
          <div className="space-y-6">
            <section className="rounded-xl border border-[#E2E7EB] bg-white p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E7EB] pb-4">
                <div className="grid flex-1 grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
                  <div>
                    <div className="text-xs text-[#64748B]">Last successful upload</div>
                    <div className="mt-1 font-mono text-xs font-medium text-[#0F172A] tabular-nums">
                      {lastSuccessAt ? new Date(lastSuccessAt).toLocaleString() : 'None yet'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#64748B]">Pending retry queue</div>
                    <div
                      className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                        pendingCount > 0 ? 'text-[#B45309]' : 'text-[#0F172A]'
                      }`}
                    >
                      {pendingCount} {pendingCount === 1 ? 'row' : 'rows'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#64748B]">Next scheduled upload</div>
                    <div className="mt-1 font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
                      {isRunning ? `${secondsUntilUpload}s` : 'Paused'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#64748B]">Last HTTP result</div>
                    <div
                      className={`mt-1 font-mono text-sm font-semibold ${
                        !lastResult
                          ? 'text-[#64748B]'
                          : lastResult.ok
                            ? 'text-[#0F766E]'
                            : 'text-[#BE123C]'
                      }`}
                    >
                      {lastResultBadge ?? 'None'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!registrationConfirmed || isUploading}
                  onClick={() => void performUpload('test')}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#0D625B] disabled:cursor-not-allowed disabled:bg-[#CBD5E1] disabled:text-[#475569] whitespace-nowrap shrink-0"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  {isUploading ? 'Sending…' : 'Send test row'}
                </button>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <p className="text-[#475569]">
                  {lastResult
                    ? lastResult.message
                    : 'No telemetry upload attempted during this session.'}
                </p>
                {!registrationConfirmed && (
                  <button
                    type="button"
                    onClick={() => navigateTo('credentials')}
                    className="inline-flex items-center gap-1 font-medium text-[#B45309] hover:underline whitespace-nowrap shrink-0"
                  >
                    Confirm registration to enable uploads
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </section>

            <TelemetryLogTable
              entries={logEntries}
              pendingCount={pendingCount}
              isUploading={isUploading}
              canUpload={registrationConfirmed && envConfig.configured && isOnline}
              onRetryPending={() => void retryPendingRows()}
              onClearFailed={handleClearFailed}
            />
          </div>
        )}

        {/* PAGE: CREDENTIALS */}
        {activePage === 'credentials' && (
          <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
            <div className="lg:col-span-7">
              <CredentialsPanel
                credentials={credentials}
                storageAvailable={storageAvailable}
                registrationConfirmed={registrationConfirmed}
                envConfig={envConfig}
                onRegenerate={handleRegenerateCredentials}
              />
            </div>

            <section className="space-y-5 rounded-xl border border-[#E2E7EB] bg-white p-5 sm:p-6 lg:col-span-5">
              <div className="border-b border-[#E2E7EB] pb-4">
                <h2 className="text-lg font-semibold tracking-tight text-[#0F172A]">
                  Registration Checklist
                </h2>
                <p className="mt-1 text-xs text-[#64748B]">
                  Complete these steps in the main app before enabling telemetry uploads.
                </p>
              </div>

              <ol className="space-y-3 text-xs leading-relaxed text-[#334155]">
                <li>
                  <strong className="font-semibold text-[#0F172A]">1. Copy credentials:</strong>{' '}
                  Copy the 8-character <span className="font-mono">device_id</span> and 12-character{' '}
                  <span className="font-mono">device_secret</span> from the panel.
                </li>
                <li>
                  <strong className="font-semibold text-[#0F172A]">2. Register in main app:</strong>{' '}
                  Add the device manually using the main app’s <span className="font-mono">Manual Registration</span> flow.
                </li>
                <li>
                  <strong className="font-semibold text-[#0F172A]">3. Confirm below:</strong>{' '}
                  Check the confirmation box to unlock scheduled 60-second uploads and the test-row sender.
                </li>
              </ol>

              <label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg border border-[#CBD5E1] bg-white p-3.5 transition-colors hover:bg-[#F8FAFB]">
                <input
                  type="checkbox"
                  checked={registrationConfirmed}
                  onChange={(e) => handleToggleRegistration(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#94A3B8] accent-[#0F766E]"
                />
                <div>
                  <div className="text-sm font-medium text-[#0F172A]">
                    Registered in main app
                  </div>
                  <div className="mt-0.5 text-xs text-[#64748B]">
                    Keep unchecked if setup is not done or credentials were just regenerated.
                  </div>
                </div>
              </label>

              {/* <div className="space-y-2 border-t border-[#E2E7EB] pt-4 text-xs text-[#475569]">
                <div className="font-medium text-[#0F172A]">Ingestion contract</div>
                <div className="font-mono text-[11px] leading-relaxed text-[#334155]">
                  POST /api/telemetry-ingest → telemetry-ingest
                  <br />
                  Headers: apikey, Content-Type, x-device-id, x-device-secret
                  <br />
                  Timestamp: UTC YYYY-MM-DDTHH:mm:ss (no trailing Z)
                  <br />
                  Payload: single JSON object (no user_uid, no array)
                </div>
              </div> */}
            </section>
          </div>
        )}

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E7EB] pt-5 text-xs text-[#64748B]">
          <span>ESP32 Energy Meter Simulator</span>
          </footer>
      </main>

      {/* Mobile bottom tab navigation (4 touch-friendly destinations) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed right-0 bottom-0 left-0 z-40 border-t border-[#E2E7EB] bg-white/95 backdrop-blur-md md:hidden"
      >
        <div className="grid h-16 grid-cols-4 items-center">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                  isActive ? 'text-[#0F766E]' : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>
                  {item.id === 'uploads' && pendingCount > 0
                    ? `${item.label} (${pendingCount})`
                    : item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
