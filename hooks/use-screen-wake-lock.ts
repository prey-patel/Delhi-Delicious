import { useEffect, useRef } from 'react';
import { isNativeAndroidApp } from '@/lib/native/android-bridge';

/**
 * Keeps the browser screen awake when active in standard web/PWA mode.
 * Inside the native Capacitor Android app, screen wake lock is handled natively
 * via WindowManager FLAG_KEEP_SCREEN_ON in KdsKioskPlugin.
 */
export function useScreenWakeLock(enabled = true) {
  const wakeLockRef = useRef<any>(null);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    if (isNativeAndroidApp()) return;
    if (!('wakeLock' in navigator)) return;

    let cancelled = false;

    const requestWakeLock = async () => {
      if (cancelled || document.hidden) return;
      try {
        if (wakeLockRef.current) return;
        const sentinel = await (navigator as any).wakeLock.request('screen');
        if (cancelled) {
          void sentinel.release?.().catch(() => {});
          return;
        }
        wakeLockRef.current = sentinel;
        sentinel.addEventListener('release', () => {
          if (wakeLockRef.current === sentinel) {
            wakeLockRef.current = null;
          }
        });
      } catch {
        // Wake lock may be rejected by battery saver or browser rules before interaction
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void requestWakeLock();
      }
    };

    void requestWakeLock();
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      if (wakeLockRef.current) {
        void wakeLockRef.current.release?.().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [enabled]);
}
