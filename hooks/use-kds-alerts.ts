import { useEffect, useRef, useState } from 'react';
import {
  KdsAudioState,
  detectNewApprovedOrderIds,
  getKdsAlarmIntervalMs,
  readKdsVolume,
  shouldEnableKdsSoundByDefault,
} from '@/lib/kds/alert-logic';
import { playKitchenBellAlarm, playWakePulse } from '@/lib/kds/sound';
import {
  acknowledgeNativeOrderAlarm,
  isNativeAndroidApp,
  syncNativeOrderAlarms,
  triggerNativeTestAlarm,
} from '@/lib/native/android-bridge';
import { acknowledgeAlertAction } from '@/app/admin/notifications/actions';

type KdsOrderSimple = {
  id: string;
  reference_code?: string;
  order_type?: string;
  table_number?: number | null;
  status: string;
  approved_at?: string | null;
  created_at?: string;
  items?: Array<{ quantity?: number; item_name_en?: string | null; item_name_pl?: string | null }>;
};

export type KdsAlertControls = {
  audioState: KdsAudioState;
  unacknowledgedCount: number;
  volume: number;
  isNativeAndroid: boolean;
  setVolume: (next: number) => void;
  testBell: () => Promise<boolean>;
  acknowledgeOrder: (orderId: string) => void;
  acknowledgeAll: () => void;
};

export type UseKdsAlertsOptions = {
  onAudioStateChange?: (state: KdsAudioState) => void;
  onUnacknowledgedChange?: (count: number) => void;
  controlsRef?: { current: KdsAlertControls | null };
};

function summarizeItems(items?: KdsOrderSimple['items']): string {
  if (!Array.isArray(items) || items.length === 0) return 'Ready for preparation';
  const parts: string[] = [];
  for (const it of items) {
    const label = `${it.quantity ?? 1} × ${(it.item_name_en || it.item_name_pl || 'Dish').trim()}`;
    if ([...parts, label].join(' · ').length > 180) break;
    parts.push(label);
  }
  return parts.join(' · ');
}

export function useKdsAlerts(currentOrders: KdsOrderSimple[], options?: UseKdsAlertsOptions) {
  const nativeAndroid = typeof window !== 'undefined' && isNativeAndroidApp();
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [audioState, setAudioState] = useState<KdsAudioState>(
    nativeAndroid ? 'running' : 'suspended'
  );
  const [unacknowledgedCount, setUnacknowledgedCount] = useState(0);
  const [volume, setVolumeState] = useState(0.95);
  const audioContextRef = useRef<AudioContext | null>(null);
  const alarmBufferRef = useRef<AudioBuffer | null>(null);
  const alarmBufferLoadingRef = useRef(false);

  const seenOrderIdsRef = useRef<Set<string>>(new Set());
  const knownApprovedIdsRef = useRef<Set<string>>(new Set());
  const unacknowledgedIdsRef = useRef<Set<string>>(new Set());
  const manuallyAckedIdsRef = useRef<Set<string>>(new Set());
  const firstUnackedAtRef = useRef<Map<string, number>>(new Map());
  const lastRingAtRef = useRef<number>(0);
  const pendingUnlockRingRef = useRef(false);
  const isFirstLoadRef = useRef(true);
  const soundEnabledRef = useRef(soundEnabled);
  const volumeRef = useRef(volume);
  const nativeConfigRef = useRef({
    sound: 'high-chime',
    continuous: true,
    repeatSec: 30,
    escalateSec: 60,
    vibrate: true,
  });
  soundEnabledRef.current = soundEnabled;
  volumeRef.current = volume;

  const getOrInitAudioContext = (): AudioContext | null => {
    if (typeof window === 'undefined' || isNativeAndroidApp()) return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
      const ctx = new AudioCtx();
      audioContextRef.current = ctx;
      const mapped = (ctx.state as string) === 'interrupted' ? 'suspended' : (ctx.state as KdsAudioState);
      setAudioState(mapped);
      ctx.onstatechange = () => {
        const nextMapped =
          (ctx.state as string) === 'interrupted' ? 'suspended' : (ctx.state as KdsAudioState);
        setAudioState(nextMapped);
      };
    }

    const ctx = audioContextRef.current;
    if (!alarmBufferRef.current && !alarmBufferLoadingRef.current && ctx) {
      alarmBufferLoadingRef.current = true;
      fetch('/alarm.mp3')
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((buf) => (buf && ctx.state !== 'closed' ? ctx.decodeAudioData(buf) : null))
        .then((decoded) => {
          if (decoded) alarmBufferRef.current = decoded;
        })
        .catch(() => {
          // Synthesized kitchen bell works offline even if /alarm.mp3 is unavailable
        });
    }
    return ctx;
  };

  const ensureAudioRunning = async (): Promise<boolean> => {
    if (isNativeAndroidApp()) {
      setAudioState('running');
      return true;
    }
    const ctx = getOrInitAudioContext();
    if (!ctx) return false;
    const currentState = ctx.state as string;
    if (currentState === 'suspended' || currentState === 'interrupted') {
      try {
        await ctx.resume();
        playWakePulse(ctx);
      } catch {
        // Browser still requires user gesture
      }
    }
    const nextState =
      (ctx.state as string) === 'interrupted' ? 'suspended' : (ctx.state as KdsAudioState);
    if (nextState === 'running') {
      try {
        sessionStorage.setItem('admin_audio_unlocked_session', 'true');
      } catch {
        // Ignore storage errors
      }
    }
    setAudioState(nextState);
    return nextState === 'running';
  };

  const ringKitchenBell = (escalated = false): boolean => {
    if (isNativeAndroidApp()) {
      // Native Android OrderAlarmService handles audible alarms so browser & native never duplicate.
      return true;
    }
    const ctx = getOrInitAudioContext();
    if (!ctx || ctx.state !== 'running') {
      pendingUnlockRingRef.current = true;
      return false;
    }
    const played = playKitchenBellAlarm(ctx, {
      volume: volumeRef.current,
      escalated,
      alarmBuffer: alarmBufferRef.current,
    });
    if (played) {
      lastRingAtRef.current = Date.now();
      pendingUnlockRingRef.current = false;
    }
    return played;
  };

  const handlersRef = useRef({
    getOrInitAudioContext,
    ensureAudioRunning,
    ringKitchenBell,
  });
  handlersRef.current = {
    getOrInitAudioContext,
    ensureAudioRunning,
    ringKitchenBell,
  };

  // Sync active unacknowledged approved orders to native Android OrderAlarmService
  const syncOrdersToNative = (orders: KdsOrderSimple[]) => {
    if (!isNativeAndroidApp()) return;
    if (!soundEnabledRef.current) {
      void syncNativeOrderAlarms([], {
        pruneMissing: true,
        managedKinds: ['approved-kds'],
      });
      return;
    }
    const cfg = nativeConfigRef.current;
    const activePayload = orders
      .filter((o) => o.status === 'approved' && unacknowledgedIdsRef.current.has(o.id))
      .map((o) => ({
        alertKey: `approved-kds:${o.id}`,
        kind: 'approved-kds',
        entityId: o.id,
        title:
          o.order_type === 'dine_in'
            ? `${o.table_number != null ? `Table ${o.table_number}` : 'Dine-in'} · Kitchen order #${o.reference_code || ''}`
            : `Kitchen order #${o.reference_code || o.id.slice(0, 6)}`,
        body: summarizeItems(o.items),
        clickPath: '/admin/kds',
        orderNumber: o.reference_code || '',
        orderType: o.order_type || '',
        tableNumber: o.table_number != null ? String(o.table_number) : '',
        sound: cfg.sound,
        continuous: cfg.continuous,
        repeatSec: cfg.repeatSec,
        escalateSec: cfg.escalateSec,
        volume: Math.round(volumeRef.current * 100),
        vibrate: cfg.vibrate,
      }));

    if (activePayload.length === 0) return;

    void syncNativeOrderAlarms(activePayload, {
      sound: cfg.sound,
      volume: Math.round(volumeRef.current * 100),
      continuous: cfg.continuous,
      repeatSec: cfg.repeatSec,
      escalateSec: cfg.escalateSec,
      vibrate: cfg.vibrate,
      pruneMissing: false,
      managedKinds: ['approved-kds'],
    });
  };

  // 1. Initialize seen orders on first load so we don't chime for old history
  useEffect(() => {
    if (isFirstLoadRef.current) {
      currentOrders.forEach((order) => {
        seenOrderIdsRef.current.add(order.id);
        if (order.status === 'approved') {
          knownApprovedIdsRef.current.add(order.id);
        }
      });
      isFirstLoadRef.current = false;
    }
  }, [currentOrders]);

  // 2. Load sound preferences & keep browser AudioContext unlocked on web
  useEffect(() => {
    if (typeof window === 'undefined') return;
    setSoundEnabled(shouldEnableKdsSoundByDefault(localStorage.getItem('kds_sound_enabled')));
    setVolumeState(
      readKdsVolume(
        localStorage.getItem('kds_alarm_volume') ?? localStorage.getItem('dd-alarm-volume')
      )
    );

    if (isNativeAndroidApp()) {
      setAudioState('running');
      try {
        const cachedSound = localStorage.getItem('admin_notification_sound');
        const cachedMode = localStorage.getItem('dd-android-alarm-mode');
        if (cachedSound) nativeConfigRef.current.sound = cachedSound;
        if (cachedMode) nativeConfigRef.current.continuous = cachedMode !== 'interval';
      } catch {
        // Ignore storage read errors
      }
      const loadNativeConfig = () => {
        if (!navigator.onLine) return;
        void fetch('/api/notifications/active-alerts?scope=kds', { cache: 'no-store' })
          .then((res) => (res.ok ? res.json() : null))
          .then((payload) => {
            const cfg = payload?.config;
            if (!cfg) return;
            nativeConfigRef.current = {
              sound: typeof cfg.sound === 'string' && cfg.sound ? cfg.sound : nativeConfigRef.current.sound,
              continuous: cfg.continuous !== false,
              repeatSec: typeof cfg.kdsRepeatSec === 'number' ? cfg.kdsRepeatSec : 30,
              escalateSec: typeof cfg.ownerSec === 'number' ? cfg.ownerSec : 60,
              vibrate: cfg.vibrationEnabled !== false,
            };
          })
          .catch(() => {});
      };
      loadNativeConfig();
      window.addEventListener('online', loadNativeConfig);
      return () => {
        window.removeEventListener('online', loadNativeConfig);
      };
    }

    const ctx = handlersRef.current.getOrInitAudioContext();
    if (ctx) {
      const mapped =
        (ctx.state as string) === 'interrupted' ? 'suspended' : (ctx.state as KdsAudioState);
      setAudioState(mapped);
      // Silently resume on mount when prior navigation/MEI permits audio without requiring another tap
      if (mapped === 'suspended') {
        void ctx
          .resume()
          .then(() => {
            const nextState =
              (ctx.state as string) === 'interrupted'
                ? 'suspended'
                : (ctx.state as KdsAudioState);
            setAudioState(nextState);
            if (nextState === 'running') {
              try {
                sessionStorage.setItem('admin_audio_unlocked_session', 'true');
              } catch {
                // Ignore storage errors
              }
            }
          })
          .catch(() => {});
      }
    }

    const handleGestureUnlock = () => {
      void handlersRef.current.ensureAudioRunning().then((running) => {
        if (
          running &&
          soundEnabledRef.current &&
          (pendingUnlockRingRef.current || unacknowledgedIdsRef.current.size > 0)
        ) {
          handlersRef.current.ringKitchenBell(false);
        }
      });
    };

    const handleVisibilityResume = () => {
      if (document.visibilityState === 'visible') {
        const currentCtx = audioContextRef.current;
        if (currentCtx && (currentCtx.state as string) === 'suspended') {
          void currentCtx.resume().catch(() => {});
        }
      }
    };

    const events: ReadonlyArray<keyof DocumentEventMap> = [
      'click',
      'pointerdown',
      'touchstart',
      'keydown',
    ];
    events.forEach((evt) =>
      document.addEventListener(evt, handleGestureUnlock, { capture: true })
    );
    document.addEventListener('visibilitychange', handleVisibilityResume);
    return () => {
      events.forEach((evt) =>
        document.removeEventListener(evt, handleGestureUnlock, { capture: true })
      );
      document.removeEventListener('visibilitychange', handleVisibilityResume);
    };
  }, []);

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      localStorage.setItem('kds_sound_enabled', String(next));
      soundEnabledRef.current = next;
      if (isNativeAndroidApp()) {
        syncOrdersToNative(currentOrders);
        return next;
      }
      if (next) {
        void handlersRef.current.ensureAudioRunning().then((running) => {
          if (running && unacknowledgedIdsRef.current.size > 0) {
            handlersRef.current.ringKitchenBell(false);
          }
        });
      }
      return next;
    });
  };

  const { onAudioStateChange, onUnacknowledgedChange, controlsRef } = options ?? {};

  useEffect(() => {
    onAudioStateChange?.(audioState);
  }, [audioState, onAudioStateChange]);

  useEffect(() => {
    onUnacknowledgedChange?.(unacknowledgedCount);
  }, [unacknowledgedCount, onUnacknowledgedChange]);

  const acknowledgeSingleOrder = (orderId: string) => {
    manuallyAckedIdsRef.current.add(orderId);
    unacknowledgedIdsRef.current.delete(orderId);
    firstUnackedAtRef.current.delete(orderId);
    if (unacknowledgedIdsRef.current.size === 0) {
      pendingUnlockRingRef.current = false;
    }
    setUnacknowledgedCount(unacknowledgedIdsRef.current.size);

    if (isNativeAndroidApp()) {
      void acknowledgeNativeOrderAlarm(`approved-kds:${orderId}`);
    }
    void acknowledgeAlertAction(orderId, 'approved-kds').catch(() => {});
  };

  if (controlsRef) {
    controlsRef.current = {
      audioState,
      unacknowledgedCount,
      volume,
      isNativeAndroid: nativeAndroid,
      setVolume: (next: number) => {
        const clamped = readKdsVolume(String(next));
        volumeRef.current = clamped;
        setVolumeState(clamped);
        if (typeof window !== 'undefined') {
          localStorage.setItem('kds_alarm_volume', String(clamped));
        }
        if (isNativeAndroidApp()) {
          syncOrdersToNative(currentOrders);
        }
      },
      testBell: async () => {
        if (isNativeAndroidApp()) {
          return await triggerNativeTestAlarm({
            sound: nativeConfigRef.current.sound,
            volume: Math.round(volumeRef.current * 100),
            vibrate: nativeConfigRef.current.vibrate,
            continuous: nativeConfigRef.current.continuous,
          });
        }
        const running = await handlersRef.current.ensureAudioRunning();
        if (!running) return false;
        return handlersRef.current.ringKitchenBell(false);
      },
      acknowledgeOrder: acknowledgeSingleOrder,
      acknowledgeAll: () => {
        const ids = Array.from(unacknowledgedIdsRef.current);
        for (const id of ids) {
          manuallyAckedIdsRef.current.add(id);
          if (isNativeAndroidApp()) {
            void acknowledgeNativeOrderAlarm(`approved-kds:${id}`);
          }
          void acknowledgeAlertAction(id, 'approved-kds').catch(() => {});
        }
        unacknowledgedIdsRef.current.clear();
        firstUnackedAtRef.current.clear();
        pendingUnlockRingRef.current = false;
        setUnacknowledgedCount(0);
      },
    };
  }

  useEffect(() => {
    if (isFirstLoadRef.current) return;

    const newlyApproved = detectNewApprovedOrderIds(currentOrders, seenOrderIdsRef.current, true);
    const activeApprovedIds = new Set(
      currentOrders.filter((o) => o.status === 'approved').map((o) => o.id)
    );

    const nowMs = Date.now();
    for (const id of newlyApproved) {
      if (!manuallyAckedIdsRef.current.has(id)) {
        unacknowledgedIdsRef.current.add(id);
        if (!firstUnackedAtRef.current.has(id)) {
          firstUnackedAtRef.current.set(id, nowMs);
        }
      }
    }

    for (const trackedId of Array.from(knownApprovedIdsRef.current)) {
      if (!activeApprovedIds.has(trackedId)) {
        knownApprovedIdsRef.current.delete(trackedId);
        unacknowledgedIdsRef.current.delete(trackedId);
        firstUnackedAtRef.current.delete(trackedId);
        if (isNativeAndroidApp()) {
          void acknowledgeNativeOrderAlarm(`approved-kds:${trackedId}`);
        }
      }
    }
    for (const id of activeApprovedIds) {
      knownApprovedIdsRef.current.add(id);
    }

    for (const trackedId of Array.from(unacknowledgedIdsRef.current)) {
      if (!activeApprovedIds.has(trackedId)) {
        unacknowledgedIdsRef.current.delete(trackedId);
        firstUnackedAtRef.current.delete(trackedId);
      }
    }

    const nextUnacked = unacknowledgedIdsRef.current.size;
    setUnacknowledgedCount(nextUnacked);

    if (isNativeAndroidApp()) {
      syncOrdersToNative(currentOrders);
      return;
    }

    if (nextUnacked === 0) {
      pendingUnlockRingRef.current = false;
      return;
    }

    if (newlyApproved.length > 0 && soundEnabled) {
      void handlersRef.current.ensureAudioRunning().then((running) => {
        if (!running || !soundEnabledRef.current) {
          pendingUnlockRingRef.current = true;
          return;
        }
        handlersRef.current.ringKitchenBell(false);
      });
    }
  }, [currentOrders, soundEnabled]);

  // Repeating & escalating kitchen alarm loop in standard browser mode until unseen orders are bumped or acknowledged
  useEffect(() => {
    if (isNativeAndroidApp() || !soundEnabled || unacknowledgedCount <= 0) return;

    const onTick = () => {
      if (!soundEnabledRef.current || unacknowledgedIdsRef.current.size === 0) return;
      let oldestStart = Date.now();
      for (const ts of firstUnackedAtRef.current.values()) {
        if (ts < oldestStart) oldestStart = ts;
      }
      const elapsed = Date.now() - oldestStart;
      const { intervalMs, escalated } = getKdsAlarmIntervalMs(elapsed);
      if (Date.now() - lastRingAtRef.current >= intervalMs) {
        if (audioContextRef.current?.state === 'running') {
          handlersRef.current.ringKitchenBell(escalated);
        } else {
          pendingUnlockRingRef.current = true;
        }
      }
    };

    let worker: Worker | null = null;
    let fallbackTimer: ReturnType<typeof setInterval> | null = null;
    let workerUrl: string | null = null;

    if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined') {
      try {
        const blob = new Blob(['setInterval(() => postMessage(1), 1000);'], {
          type: 'application/javascript',
        });
        workerUrl = URL.createObjectURL(blob);
        worker = new Worker(workerUrl);
        worker.onmessage = onTick;
      } catch {
        worker = null;
      }
    }

    if (!worker) {
      fallbackTimer = setInterval(onTick, 1000);
    }

    return () => {
      if (worker) worker.terminate();
      if (workerUrl) URL.revokeObjectURL(workerUrl);
      if (fallbackTimer) clearInterval(fallbackTimer);
    };
  }, [soundEnabled, unacknowledgedCount]);

  // Blink browser tab title whenever unacknowledged kitchen orders are waiting
  useEffect(() => {
    if (typeof document === 'undefined' || unacknowledgedCount <= 0) return;
    const baseTitle = document.title.replace(/^🔔\s*\(\d+\)\s*NEW ORDER\s*·\s*/i, '');
    let flash = false;
    const timer = setInterval(() => {
      flash = !flash;
      document.title = flash ? `🔔 (${unacknowledgedCount}) NEW ORDER · ${baseTitle}` : baseTitle;
    }, 1100);
    return () => {
      clearInterval(timer);
      document.title = baseTitle;
    };
  }, [unacknowledgedCount]);

  const unlockAudio = () => {
    if (isNativeAndroidApp()) return;
    void handlersRef.current.ensureAudioRunning();
  };

  return {
    soundEnabled,
    toggleSound,
    unlockAudio,
    isNativeAndroid: nativeAndroid,
  };
}
