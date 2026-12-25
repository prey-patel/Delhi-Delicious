import { useEffect, useRef, useState, useCallback } from 'react';

import {
  KdsAudioState,
  detectNewApprovedOrderIds,
  getKdsAlarmIntervalMs,
  readKdsVolume,
  shouldEnableKdsSoundByDefault,
} from '@/lib/kds/alert-logic';
import { playKitchenBellAlarm, playWakePulse } from '@/lib/kds/sound';

type KdsOrderSimple = {
  id: string;
  status: string;
};

/**
 * Custom hook to manage KDS Kitchen one-time sound alerts.
 * Features:
 * - One-time dual-tone bell sound ("ding ding") when a new approved order arrives.
 * - Prevents playing audio for old approved orders on page mount.
 * - Local-only seen state to prevent duplicates.
 */
export type KdsAlertControls = {
  audioState: KdsAudioState;
  unacknowledgedCount: number;
  volume: number;
  setVolume: (next: number) => void;
  testBell: () => Promise<boolean>;
  acknowledgeAll: () => void;
};

export type UseKdsAlertsOptions = {
  onAudioStateChange?: (state: KdsAudioState) => void;
  onUnacknowledgedChange?: (count: number) => void;
  controlsRef?: { current: KdsAlertControls | null };
};

export function useKdsAlerts(currentOrders: KdsOrderSimple[], options?: UseKdsAlertsOptions) {
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [audioState, setAudioState] = useState<KdsAudioState>('suspended');
  const [unacknowledgedCount, setUnacknowledgedCount] = useState(0);
  const [volume, setVolumeState] = useState(0.95);
  const audioContextRef = useRef<AudioContext | null>(null);
  const alarmBufferRef = useRef<AudioBuffer | null>(null);
  const alarmBufferLoadingRef = useRef(false);

  // Track seen order IDs to prevent replay. Initialized to true for all orders present on first load.
  const seenOrderIdsRef = useRef<Set<string>>(new Set());
  const unacknowledgedIdsRef = useRef<Set<string>>(new Set());
  const firstUnackedAtRef = useRef<number | null>(null);
  const lastRingAtRef = useRef<number>(0);
  const pendingUnlockRingRef = useRef(false);
  const isFirstLoadRef = useRef(true);
  const soundEnabledRef = useRef(soundEnabled);
  const volumeRef = useRef(volume);
  soundEnabledRef.current = soundEnabled;
  volumeRef.current = volume;

  const getOrInitAudioContext = (): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
      const ctx = new AudioCtx();
      audioContextRef.current = ctx;
      setAudioState(ctx.state as KdsAudioState);
      ctx.onstatechange = () => {
        setAudioState(ctx.state as KdsAudioState);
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
          // Synthesized brass kitchen bell works offline even if /alarm.mp3 is unavailable
        });
    }
    return ctx;
  };

  const ensureAudioRunning = async (): Promise<boolean> => {
    const ctx = getOrInitAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
        playWakePulse(ctx);
      } catch {
        // Browser still requires user gesture
      }
    }
    const nextState = ctx.state as KdsAudioState;
    setAudioState(nextState);
    return nextState === 'running';
  };

  const ringKitchenBell = (escalated = false): boolean => {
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

  // 1. Initialize seen orders on first load so we don't chime for old history
  useEffect(() => {
    if (isFirstLoadRef.current && currentOrders.length > 0) {
      currentOrders.forEach((order) => {
        seenOrderIdsRef.current.add(order.id);
      });
      isFirstLoadRef.current = false;
      console.log('[KDS Alerts] Initialized seen set with existing orders:', seenOrderIdsRef.current.size);
    } else if (isFirstLoadRef.current && currentOrders.length === 0) {
      // If we load with 0 orders, we've handled first load, next arrivals will chime
      isFirstLoadRef.current = false;
    }
  }, [currentOrders]);

  // 2. Load sound preferences & keep browser AudioContext unlocked on any staff tap/key
  useEffect(() => {
    if (typeof window === 'undefined') return;
    setSoundEnabled(shouldEnableKdsSoundByDefault(localStorage.getItem('kds_sound_enabled')));
    setVolumeState(
      readKdsVolume(
        localStorage.getItem('kds_alarm_volume') ?? localStorage.getItem('dd-alarm-volume')
      )
    );

    const ctx = handlersRef.current.getOrInitAudioContext();
    if (ctx) setAudioState(ctx.state as KdsAudioState);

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

    const events: ReadonlyArray<keyof DocumentEventMap> = [
      'click',
      'pointerdown',
      'touchstart',
      'keydown',
    ];
    events.forEach((evt) =>
      document.addEventListener(evt, handleGestureUnlock, { capture: true, passive: true })
    );
    return () => {
      events.forEach((evt) =>
        document.removeEventListener(evt, handleGestureUnlock, { capture: true })
      );
    };
  }, []);

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      localStorage.setItem('kds_sound_enabled', String(next));
      soundEnabledRef.current = next;
      if (next) {
        void handlersRef.current.ensureAudioRunning().then((running) => {
          if (running) handlersRef.current.ringKitchenBell(false);
        });
      }
      return next;
    });
  };

  const playKitchenChime = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      }
      const ctx = audioContextRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume();
      }

      // High-pitched premium double service bell chime (alert name: kds-new-order-alert)
      const now = ctx.currentTime;
      
      // Helper function to play a single resonant chord strike
      const triggerStrike = (timeOffset: number, decayDuration: number, strikeVolume: number) => {
        const strikeTime = now + timeOffset;
        const notes = [
          { freq: 523.25, type: 'triangle' as const, volCoeff: 0.35 }, // C5 Carrier
          { freq: 659.25, type: 'sine' as const, volCoeff: 0.25 },     // E5 Harmonizer
          { freq: 783.99, type: 'sine' as const, volCoeff: 0.25 },     // G5 Accent
          { freq: 1046.50, type: 'sine' as const, volCoeff: 0.15 }     // C6 Ringing High
        ];

        notes.forEach(({ freq, type, volCoeff }) => {
          const osc = ctx.createOscillator();
          const gainNode = ctx.createGain();
          osc.connect(gainNode);
          gainNode.connect(ctx.destination);
          
          osc.type = type;
          osc.frequency.setValueAtTime(freq, strikeTime);
          
          gainNode.gain.setValueAtTime(strikeVolume * volCoeff, strikeTime);
          gainNode.gain.exponentialRampToValueAtTime(0.001, strikeTime + decayDuration);
          
          osc.start(strikeTime);
          osc.stop(strikeTime + decayDuration + 0.1);
        });
      };

      // Play 3 loud strikes (triple service bell) lasting over 3.5 seconds total
      triggerStrike(0, 1.2, 0.7);    // Strike 1
      triggerStrike(0.4, 1.2, 0.7);  // Strike 2
      triggerStrike(0.8, 2.7, 0.9);  // Strike 3 (long ring-out tail)

    } catch (err) {
      console.error('[KDS Alerts] Failed to play kitchen chime:', err);
    }
  }, []);

  // 3. Monitor new orders and trigger chime if unseen
  const { onAudioStateChange, onUnacknowledgedChange, controlsRef } = options ?? {};

  useEffect(() => {
    onAudioStateChange?.(audioState);
  }, [audioState, onAudioStateChange]);

  useEffect(() => {
    onUnacknowledgedChange?.(unacknowledgedCount);
  }, [unacknowledgedCount, onUnacknowledgedChange]);

  if (controlsRef) {
    controlsRef.current = {
      audioState,
      unacknowledgedCount,
      volume,
      setVolume: (next: number) => {
        const clamped = readKdsVolume(String(next));
        volumeRef.current = clamped;
        setVolumeState(clamped);
        if (typeof window !== 'undefined') {
          localStorage.setItem('kds_alarm_volume', String(clamped));
        }
      },
      testBell: async () => {
        const running = await handlersRef.current.ensureAudioRunning();
        if (!running) return false;
        const ok = handlersRef.current.ringKitchenBell(false);
        if (!ok) playKitchenChime();
        return ok;
      },
      acknowledgeAll: () => {
        unacknowledgedIdsRef.current.clear();
        firstUnackedAtRef.current = null;
        pendingUnlockRingRef.current = false;
        setUnacknowledgedCount(0);
      },
    };
  }

  useEffect(() => {
    // If it's still first load setup, skip
    if (isFirstLoadRef.current) return;

    const newlyApproved = detectNewApprovedOrderIds(currentOrders, seenOrderIdsRef.current, true);
    const activeApprovedIds = new Set(
      currentOrders.filter((o) => o.status === 'approved').map((o) => o.id)
    );

    for (const id of newlyApproved) {
      unacknowledgedIdsRef.current.add(id);
      console.log('[KDS Alerts] New unseen order arrived:', id);
    }
    for (const trackedId of Array.from(unacknowledgedIdsRef.current)) {
      if (!activeApprovedIds.has(trackedId)) {
        unacknowledgedIdsRef.current.delete(trackedId);
      }
    }

    const nextUnacked = unacknowledgedIdsRef.current.size;
    setUnacknowledgedCount(nextUnacked);

    if (nextUnacked === 0) {
      firstUnackedAtRef.current = null;
      pendingUnlockRingRef.current = false;
      return;
    }

    if (firstUnackedAtRef.current === null) {
      firstUnackedAtRef.current = Date.now();
    }

    if (newlyApproved.length > 0 && soundEnabled) {
      void handlersRef.current.ensureAudioRunning().then((running) => {
        if (!running || !soundEnabledRef.current) {
          pendingUnlockRingRef.current = true;
          return;
        }
        const played = handlersRef.current.ringKitchenBell(false);
        if (!played) playKitchenChime();
      });
    }
  }, [currentOrders, soundEnabled, playKitchenChime]);

  // Repeating & escalating kitchen alarm loop until unseen orders are bumped or acknowledged
  useEffect(() => {
    if (!soundEnabled || unacknowledgedCount <= 0) return;

    const onTick = () => {
      if (!soundEnabledRef.current || unacknowledgedIdsRef.current.size === 0) return;
      const startedAt = firstUnackedAtRef.current ?? Date.now();
      const elapsed = Date.now() - startedAt;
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
    if (!audioContextRef.current) {
      audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    if (audioContextRef.current.state === 'suspended') {
      audioContextRef.current.resume();
    }
  };

  return {
    soundEnabled,
    toggleSound,
    unlockAudio,
    playKitchenChime
  };
}
