import { useEffect, useRef, useState } from 'react';
import { getAlertSoundSignedUrlAction } from '@/app/admin/settings/actions';
import {
  isSynthAlertSound,
  playSynthesizedAlert,
  resolveAlertSoundUrl,
} from '@/lib/admin/alert-sound';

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
 * Manages continuous escalating audio alerts and blinking tab titles when pending orders exist.
 * Coordinates playback across tabs via BroadcastChannel and keeps the active sound buffer synced
 * with the current soundSetting without stale worker closures or race conditions.
 */
export function useAdminOrderAlerts(
  pendingCount: number,
  soundSetting: string = 'alarm-drum-bass',
  soundSettingReady: boolean = true
) {
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isLeader, setIsLeader] = useState(true);
  const [isVisible, setIsVisible] = useState(true);
  const [audioState, setAudioState] = useState<AudioContextState>('suspended');
  const [hasUnlockedInSession, setHasUnlockedInSession] = useState(false);

  const audioContextRef = useRef<AudioContext | null>(null);
  const decodedBufferRef = useRef<AudioBuffer | null>(null);
  const loadedSoundKeyRef = useRef<string | null>(null);
  const loadingPromiseRef = useRef<Promise<AudioBuffer | null> | null>(null);
  const loadingKeyRef = useRef<string | null>(null);
  const loadRequestIdRef = useRef(0);
  const activeBufferSourceRef = useRef<AudioBufferSourceNode | null>(null);

  const isPlayingRef = useRef(false);
  const workerRef = useRef<Worker | null>(null);

  const tabIdRef = useRef(Math.random());
  const lastLeaderPingRef = useRef<number>(Date.now());
  const pendingStartTimeRef = useRef<number | null>(null);
  const currentStageRef = useRef<1 | 2 | 3>(1);

  const soundSettingRef = useRef(soundSetting);
  soundSettingRef.current = soundSetting;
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
      if (sessionStorage.getItem('admin_audio_unlocked_session') === 'true') {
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
    if (typeof window === 'undefined') return null;
    if (!audioContextRef.current) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      ctx.onstatechange = () => {
        setAudioState(ctx.state);
      };
      audioContextRef.current = ctx;
      setAudioState(ctx.state);
    }

    const ctx = audioContextRef.current;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
        setAudioState(ctx.state);
      } catch (err) {
        console.error('[Audio Alerts] AudioContext resume failed:', err);
      }
    }
    return ctx;
  };

  const stopActiveBufferSource = () => {
    if (activeBufferSourceRef.current) {
      try {
        activeBufferSourceRef.current.stop();
        activeBufferSourceRef.current.disconnect();
      } catch {
        // Ignore already-stopped source errors
      }
      activeBufferSourceRef.current = null;
    }
  };

  const loadSoundBuffer = async (targetSetting: string): Promise<AudioBuffer | null> => {
    if (!soundSettingReadyRef.current || isSynthAlertSound(targetSetting)) {
      return null;
    }

    if (decodedBufferRef.current && loadedSoundKeyRef.current === targetSetting) {
      return decodedBufferRef.current;
    }

    if (loadingPromiseRef.current && loadingKeyRef.current === targetSetting) {
      return loadingPromiseRef.current;
    }

    const requestId = ++loadRequestIdRef.current;
    loadingKeyRef.current = targetSetting;

    const promise = (async () => {
      try {
        const ctx = await ensureAudioContext();
        if (!ctx) return null;

        const audioUrl = await resolveAlertSoundUrl(targetSetting, getAlertSoundSignedUrlAction);
        const fetchRes = await fetch(audioUrl, { cache: 'no-store' });
        if (!fetchRes.ok) {
          throw new Error(`Failed to fetch alert audio (${fetchRes.status})`);
        }

        const arrayBuffer = await fetchRes.arrayBuffer();
        const decodedBuffer = await ctx.decodeAudioData(arrayBuffer);

        // Discard result if soundSetting changed while this download/decode was in flight.
        if (requestId !== loadRequestIdRef.current || soundSettingRef.current !== targetSetting) {
          return null;
        }

        decodedBufferRef.current = decodedBuffer;
        loadedSoundKeyRef.current = targetSetting;
        return decodedBuffer;
      } catch (err) {
        console.error('[Audio Alerts] Failed to load/decode alert sound:', err);
        return null;
      } finally {
        if (loadingKeyRef.current === targetSetting) {
          loadingKeyRef.current = null;
          loadingPromiseRef.current = null;
        }
      }
    })();

    loadingPromiseRef.current = promise;
    return promise;
  };

  const playTone = (stage: 1 | 2 | 3) => {
    const ctx = audioContextRef.current;
    const activeSetting = soundSettingRef.current;
    if (!ctx || ctx.state === 'suspended' || !soundSettingReadyRef.current) return;

    try {
      const scale=Math.min(100,Math.max(0,Number(localStorage.getItem('dd-alarm-volume')||100)))/100;
      if (isSynthAlertSound(activeSetting)) {
        playSynthesizedAlert(ctx, activeSetting, stage, scale);
        return;
      }

      if (!decodedBufferRef.current || loadedSoundKeyRef.current !== activeSetting) {
        void loadSoundBuffer(activeSetting);
        return;
      }

      stopActiveBufferSource();

      const now = ctx.currentTime;
      const source = ctx.createBufferSource();
      source.buffer = decodedBufferRef.current;

      const gain = ctx.createGain();
      source.connect(gain);
      gain.connect(ctx.destination);

      const volume = stage === 1 ? 0.25 : stage === 2 ? 0.6 : 1.0;
      gain.gain.setValueAtTime(volume*scale, now);

      if (stage === 3) {
        source.playbackRate.setValueAtTime(1.15, now);
      }

      activeBufferSourceRef.current = source;
      source.onended = () => {
        if (activeBufferSourceRef.current === source) {
          activeBufferSourceRef.current = null;
        }
      };
      source.start(now);
    } catch (err) {
      console.warn('[Audio Alerts] Sound playback error:', err);
    }
  };

  const playToneRef = useRef(playTone);
  playToneRef.current = playTone;

  const unlockAudio = async () => {
    const ctx = await ensureAudioContext();
    if (!ctx) return;

    try {
      sessionStorage.setItem('admin_audio_unlocked_session', 'true');
      setHasUnlockedInSession(true);
    } catch {
      // Ignore private browsing errors
    }

    // Silent 20ms oscillator pulse wakes Safari/iOS Web Audio without triggering audible chime snippets.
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

    const activeSetting = soundSettingRef.current;
    if (soundSettingReadyRef.current && !isSynthAlertSound(activeSetting)) {
      const loaded = await loadSoundBuffer(activeSetting);
      if (
        loaded &&
        soundEnabledRef.current &&
        pendingCountRef.current > 0 &&
        isLeaderRef.current &&
        isPlayingRef.current
      ) {
        playToneRef.current(currentStageRef.current);
      }
    }
  };

  // Unlock AudioContext on first user gesture anywhere in the panel
  useEffect(() => {
    if (typeof window === 'undefined') return;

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

  // Invalidate cached audio buffer whenever soundSetting changes, and preload if ready
  useEffect(() => {
    loadRequestIdRef.current += 1;
    loadingKeyRef.current = null;
    loadingPromiseRef.current = null;
    decodedBufferRef.current = null;
    loadedSoundKeyRef.current = null;
    stopActiveBufferSource();

    if (!soundSettingReady) return;

    if (isSynthAlertSound(soundSetting)) {
      if (soundEnabled && pendingCount > 0 && isLeader) {
        playToneRef.current(currentStageRef.current);
      }
      return;
    }

    if (audioContextRef.current || (soundEnabled && pendingCount > 0 && isLeader)) {
      void loadSoundBuffer(soundSetting).then((buf) => {
        if (
          buf &&
          soundEnabledRef.current &&
          pendingCountRef.current > 0 &&
          isLeaderRef.current &&
          isPlayingRef.current
        ) {
          playToneRef.current(currentStageRef.current);
        }
      });
    }
  }, [soundSetting, soundSettingReady]);

  // Web Worker Initialization (always invokes playToneRef.current so closure is never stale)
  useEffect(() => {
    if (typeof window === 'undefined') return;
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

  // Cross-tab leadership election
  useEffect(() => {
    if (typeof window === 'undefined') return;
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

  // Tab Visibility Tracker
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

  // Title Blinking Handler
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
    stopActiveBufferSource();
    if (workerRef.current) {
      workerRef.current.postMessage({ action: 'stop' });
    }
  };

  const startSound = (interval: number) => {
    if (isPlayingRef.current) return;
    isPlayingRef.current = true;
    try {
      void unlockAudio().then(() => {
        if (
          isPlayingRef.current &&
          isSynthAlertSound(soundSettingRef.current) &&
          soundSettingReadyRef.current
        ) {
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

  // Core Alert Coordinator with Escalating Timer Loop
  useEffect(() => {
    if (!soundEnabled || pendingCount === 0 || !isLeader || !soundSettingReady) {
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
    startSound(8000);

    const checkStageInterval = setInterval(() => {
      if (pendingStartTimeRef.current === null) return;
      const elapsedSec = (Date.now() - pendingStartTimeRef.current) / 1000;

      let targetStage: 1 | 2 | 3 = 1;
      let targetInterval = 8000;

      if (elapsedSec >= 120) {
        targetStage = 3;
        targetInterval = 1500;
      } else if (elapsedSec >= 30) {
        targetStage = 2;
        targetInterval = 4000;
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
  }, [soundEnabled, pendingCount, isLeader, soundSettingReady]);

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
  };
}
