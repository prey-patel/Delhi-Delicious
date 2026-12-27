import { useEffect, useRef, useState } from 'react';
import { ONLY_ALERT_SOUND, playSynthesizedAlert } from '@/lib/admin/alert-sound';
import { isNativeAndroidApp } from '@/lib/native/android-bridge';

const createWorkerBlobUrl = () => {
  const code = `
    let timer = null;
    self.onmessage = function(e) {
      const { action, interval } = e.data;
      if (action === 'start') {
        if (timer) clearInterval(timer);
        timer = setInterval(() => {
          self.postMessage('tick');
        }, interval || 2000);
      } else if (action === 'stop') {
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
      } else if (action === 'setInterval') {
        if (timer) {
          clearInterval(timer);
          timer = setInterval(() => {
            self.postMessage('tick');
          }, interval);
        }
      }
    };
  `;
  const blob = new Blob([code], { type: 'application/javascript' });
  return URL.createObjectURL(blob);
};

/**
 * Manages continuous escalating high-pitched chime alerts and blinking tab titles in browser mode.
 * When running inside the native Capacitor Android app, audible alerting is delegated to
 * OrderAlarmService to prevent duplicate alarms between browser Web Audio and Android.
 */
export function useAdminOrderAlerts(
  pendingCount: number,
  _soundSetting: string = ONLY_ALERT_SOUND,
  soundSettingReady: boolean = true, repeatSec=30, escalateSec=60
) {
  const nativeAndroid = typeof window !== 'undefined' && isNativeAndroidApp();
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isLeader, setIsLeader] = useState(true);
  const [isVisible, setIsVisible] = useState(true);
  const [audioState, setAudioState] = useState<AudioContextState>(
    nativeAndroid ? 'running' : 'suspended'
  );
  const [hasUnlockedInSession, setHasUnlockedInSession] = useState(nativeAndroid);

  const audioContextRef = useRef<AudioContext | null>(null);
  const isPlayingRef = useRef(false);
  const workerRef = useRef<Worker | null>(null);

  const tabIdRef = useRef(Math.random());
  const lastLeaderPingRef = useRef<number>(Date.now());
  const pendingStartTimeRef = useRef<number | null>(null);
  const currentStageRef = useRef<1 | 2 | 3>(1);

  const soundSettingReadyRef = useRef(soundSettingReady);
  soundSettingReadyRef.current = soundSettingReady;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const pendingCountRef = useRef(pendingCount);
  pendingCountRef.current = pendingCount;
  const isLeaderRef = useRef(isLeader);
  isLeaderRef.current = isLeader;

  const originalTitleRef = useRef<string>('');
  const blinkIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (isNativeAndroidApp() || sessionStorage.getItem('admin_audio_unlocked_session') === 'true') {
        setHasUnlockedInSession(true);
      }
      const stored = localStorage.getItem('admin_sound_enabled');
      if (stored === 'false') {
        setSoundEnabled(false);
      } else {
        setSoundEnabled(true);
        localStorage.setItem('admin_sound_enabled', 'true');
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const ensureAudioContext = async (): Promise<AudioContext | null> => {
    if (typeof window === 'undefined' || isNativeAndroidApp()) return null;
    if (!audioContextRef.current) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      ctx.onstatechange = () => {
        setAudioState(ctx.state);
      };
      audioContextRef.current = ctx;
      setAudioState(ctx.state);
    }

    const ctx = audioContextRef.current;
    const rawState = ctx.state as string;
    if (rawState === 'suspended' || rawState === 'interrupted') {
      try {
        await ctx.resume();
        setAudioState(ctx.state);
      } catch (err) {
        console.error('[Audio Alerts] AudioContext resume failed:', err);
      }
    }
    return ctx;
  };

  const playTone = (stage: 1 | 2 | 3) => {
    if (isNativeAndroidApp()) return;
    const ctx = audioContextRef.current;
    if (!ctx || ctx.state !== 'running' || !soundSettingReadyRef.current) return;

    try {
      const scale =
        Math.min(100, Math.max(0, Number(localStorage.getItem('dd-alarm-volume') || 100))) / 100;
      playSynthesizedAlert(ctx, ONLY_ALERT_SOUND, stage, scale);
    } catch (err) {
      console.warn('[Audio Alerts] Sound playback error:', err);
    }
  };

  const playToneRef = useRef(playTone);
  playToneRef.current = playTone;

  const unlockAudio = async () => {
    if (isNativeAndroidApp()) {
      setAudioState('running');
      setHasUnlockedInSession(true);
      return;
    }

    const ctx = await ensureAudioContext();
    if (!ctx) return;

    try {
      sessionStorage.setItem('admin_audio_unlocked_session', 'true');
      setHasUnlockedInSession(true);
    } catch {
      // Ignore private browsing errors
    }

    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.02);
    } catch {
      // Ignore wake errors
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined' || isNativeAndroidApp()) return;

    const handleGlobalInteraction = () => {
      void unlockAudio();
      document.removeEventListener('click', handleGlobalInteraction);
      document.removeEventListener('touchstart', handleGlobalInteraction);
    };

    document.addEventListener('click', handleGlobalInteraction);
    document.addEventListener('touchstart', handleGlobalInteraction);

    return () => {
      document.removeEventListener('click', handleGlobalInteraction);
      document.removeEventListener('touchstart', handleGlobalInteraction);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || isNativeAndroidApp()) return;
    const url = createWorkerBlobUrl();
    const worker = new Worker(url);

    worker.onmessage = (e) => {
      if (e.data === 'tick') {
        playToneRef.current(currentStageRef.current);
      }
    };

    workerRef.current = worker;

    return () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || isNativeAndroidApp()) return;
    const channel = new BroadcastChannel('delhi_delicious_orders_alert_channel');

    const ping = () => {
      channel.postMessage({ type: 'ping', tabId: tabIdRef.current });
    };

    const interval = setInterval(ping, 1000);
    ping();

    const handleMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (msg && msg.type === 'ping') {
        if (msg.tabId < tabIdRef.current) {
          setIsLeader(false);
          lastLeaderPingRef.current = Date.now();
        }
      }
    };

    channel.addEventListener('message', handleMessage);

    const watchdog = setInterval(() => {
      if (!isLeader && Date.now() - lastLeaderPingRef.current > 2500) {
        setIsLeader(true);
      }
    }, 1000);

    return () => {
      clearInterval(interval);
      clearInterval(watchdog);
      channel.removeEventListener('message', handleMessage);
      channel.close();
    };
  }, [isLeader]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibility = () => {
      setIsVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const startBlinking = () => {
    if (typeof window === 'undefined' || blinkIntervalRef.current) return;
    if (!originalTitleRef.current) {
      originalTitleRef.current = document.title;
    }
    let showAlt = true;
    blinkIntervalRef.current = setInterval(() => {
      document.title = showAlt ? '🔴 NEW ORDER! 🔴' : originalTitleRef.current;
      showAlt = !showAlt;
    }, 1000);
  };

  const stopBlinking = () => {
    if (blinkIntervalRef.current) {
      clearInterval(blinkIntervalRef.current);
      blinkIntervalRef.current = null;
    }
    if (originalTitleRef.current) {
      document.title = originalTitleRef.current;
      originalTitleRef.current = '';
    }
  };

  useEffect(() => {
    if (!isVisible && pendingCount > 0) {
      startBlinking();
    } else {
      stopBlinking();
    }
    return () => stopBlinking();
  }, [pendingCount, isVisible]);

  const stopSound = () => {
    isPlayingRef.current = false;
    if (workerRef.current) {
      workerRef.current.postMessage({ action: 'stop' });
    }
  };

  const startSound = (interval: number) => {
    if (isNativeAndroidApp() || isPlayingRef.current) return;
    isPlayingRef.current = true;
    try {
      void unlockAudio().then(() => {
        if (isPlayingRef.current && soundSettingReadyRef.current) {
          playToneRef.current(currentStageRef.current);
        }
      });

      if (workerRef.current) {
        workerRef.current.postMessage({ action: 'start', interval });
      }
    } catch (err) {
      console.error('[Audio Alerts] AudioContext start failed:', err);
    }
  };

  useEffect(() => {
    if (isNativeAndroidApp() || !soundEnabled || pendingCount === 0 || !isLeader || !soundSettingReady) {
      stopSound();
      if (pendingCount === 0) {
        pendingStartTimeRef.current = null;
      }
      return;
    }

    if (pendingStartTimeRef.current === null) {
      pendingStartTimeRef.current = Date.now();
    }

    currentStageRef.current = 1;
    const cadence=Math.max(2,repeatSec)*1000;
    startSound(cadence);

    const checkStageInterval = setInterval(() => {
      if (pendingStartTimeRef.current === null) return;
      const elapsedSec = (Date.now() - pendingStartTimeRef.current) / 1000;

      let targetStage: 1 | 2 | 3 = 1;
      let targetInterval = cadence;

      if (elapsedSec >= escalateSec) {
        targetStage = 3;
        targetInterval = 2000;
      } else if (elapsedSec >= escalateSec/2) {
        targetStage = 2;
        targetInterval = Math.max(2000,cadence/2);
      }

      if (targetStage !== currentStageRef.current) {
        currentStageRef.current = targetStage;
        if (workerRef.current && isPlayingRef.current) {
          workerRef.current.postMessage({ action: 'setInterval', interval: targetInterval });
        }
      }
    }, 1000);

    return () => {
      clearInterval(checkStageInterval);
      stopSound();
    };
  }, [soundEnabled, pendingCount, isLeader, soundSettingReady, repeatSec, escalateSec]);

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('admin_sound_enabled', String(next));
      } catch {
        // Ignore storage errors
      }
      if (!next) {
        stopSound();
      }
      return next;
    });
  };

  return {
    soundEnabled,
    toggleSound,
    unlockAudio,
    isLeader,
    audioState,
    hasUnlockedInSession,
    isNativeAndroid: nativeAndroid,
  };
}
