'use client';

import { useEffect, useSyncExternalStore } from 'react';
import {
  deviceState,
  registerFcmDeviceAction,
  subscribeToPushAction,
  unsubscribeFromPushAction,
} from '@/app/admin/notifications/actions';
import {
  getNativeDeviceDiagnostics,
  isNativeAndroidApp,
  registerNativePushToken,
  requestNativeNotificationPermission,
  unregisterNativePushToken,
} from '@/lib/native/android-bridge';

const key = 'dd-push-id';
const transportKey = 'dd-push-transport';
type State = 'checking' | 'off' | 'blocked' | 'unsupported' | 'ready' | 'configuration' | 'error' | 'offline';
let state: State = 'checking';
let busy = false;
let nativeCleanup: (() => void) | null = null;
import {useRouter} from 'next/navigation';
let navigateAdmin: ((href:string)=>void) | undefined;
let nativeTokenCache: string | null = null;
const listeners = new Set<() => void>();

function watch(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function publish(value: State) {
  state = value;
  listeners.forEach((fn) => fn());
}

export function useDeviceStatus() {
  return useSyncExternalStore(watch, () => state, () => 'checking' as State);
}

const supported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function pushManager() {
  await navigator.serviceWorker.register('/sw.js');
  const reg = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => setTimeout(reject, 10000)),
  ]);
  return reg.pushManager;
}

function detectWebPlatform(): 'ios' | 'android' | 'web' {
  if (typeof navigator === 'undefined') return 'web';
  if (/iPhone|iPad|iPod/i.test(navigator.userAgent)) return 'ios';
  if (/Android/i.test(navigator.userAgent)) return 'android';
  return 'web';
}

async function sendTelemetryHeartbeat() {
  const subId = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  if (!subId || !navigator.onLine) return;

  if (isNativeAndroidApp()) {
    const diag = await getNativeDeviceDiagnostics();
    await fetch('/api/notifications/lifecycle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'heartbeat',
        subscriptionId: subId,
        platform: 'android',
        appVersion: diag?.appVersion,
        deviceModel: diag ? `${diag.manufacturer} ${diag.model}`.trim() : undefined,
        osVersion: diag?.osVersion,
        permissionStatus: diag?.permissionStatus,
        batteryExempt: diag?.batteryExempt,
        kdsAlwaysOn: diag?.kdsAlwaysOn,
        kioskActive: diag?.kioskActive,
        isOnline: true,
      }),
    }).catch(() => {});
    return;
  }

  const perm =
    typeof Notification !== 'undefined'
      ? Notification.permission === 'default'
        ? 'prompt'
        : Notification.permission
      : 'unknown';

  await fetch('/api/notifications/lifecycle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      event: 'heartbeat',
      subscriptionId: subId,
      platform: detectWebPlatform(),
      permissionStatus: perm,
      isOnline: navigator.onLine,
    }),
  }).catch(() => {});
}

async function registerFcmToken(token: string) {
  nativeTokenCache = token;
  const diag = await getNativeDeviceDiagnostics();
  const previousId = localStorage.getItem(key);
  const label = diag ? `${diag.manufacturer} ${diag.model}`.trim() : 'Android App';
  const res = await registerFcmDeviceAction({
    fcmToken: token,
    previousId,
    deviceLabel: label,
    telemetry: {
      platform: 'android',
      appVersion: diag?.appVersion,
      deviceModel: label,
      osVersion: diag?.osVersion,
      permissionStatus: diag?.permissionStatus || 'granted',
      batteryExempt: diag?.batteryExempt ?? null,
      kdsAlwaysOn: diag?.kdsAlwaysOn ?? false,
      kioskActive: diag?.kioskActive ?? false,
      isOnline: true,
    },
  });
  localStorage.setItem(key, res.id);
  localStorage.setItem(transportKey, 'fcm');
  publish(res.fcmConfigured ? 'ready' : 'configuration');
}

export async function syncPush(explicit = false) {
  if (busy) return;
  if (!navigator.onLine) return publish('offline');

  if (isNativeAndroidApp()) {
    busy = true;
    try {
      let diag = await getNativeDeviceDiagnostics();
      if (explicit && diag?.permissionStatus !== 'granted') {
        publish('checking');
        const nextStatus = await requestNativeNotificationPermission();
        if (nextStatus === 'denied') return publish('blocked');
        diag = await getNativeDeviceDiagnostics();
      }
      if (diag?.permissionStatus === 'denied') return publish('blocked');

      if (!nativeCleanup) {
        nativeCleanup = await registerNativePushToken(
          (token) => {
            void registerFcmToken(token).catch(() => publish('error'));
          },
          (clickPath) => {
            if (/^\/admin(\/|$)/i.test(clickPath) && window.location.pathname !== clickPath) {
              if(navigateAdmin)navigateAdmin(clickPath);
              else window.location.assign(clickPath);
            }
          }
        );
      } else if (nativeTokenCache) {
        await registerFcmToken(nativeTokenCache);
      }

      if (!nativeTokenCache && localStorage.getItem(key)) {
        await sendTelemetryHeartbeat();
        publish('ready');
      } else if (!nativeTokenCache) {
        publish(diag?.permissionStatus === 'granted' ? 'checking' : 'off');
      }
    } catch {
      publish('error');
    } finally {
      busy = false;
    }
    return;
  }

  if (!supported()) return publish('unsupported');
  if (Notification.permission === 'denied') return publish('blocked');
  const vapid = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!vapid) return publish('configuration');
  busy = true;
  try {
    if (explicit) {
      publish('checking');
      if ((await Notification.requestPermission()) !== 'granted') return publish('blocked');
    }
    if (Notification.permission !== 'granted') return publish('off');
    const manager = await pushManager();
    let sub = await manager.getSubscription();
    const previous = localStorage.getItem(key);
    const result = await deviceState(sub?.endpoint || '', previous);
    if (result === 'configuration') return publish(result);
    if (!explicit && result === 'off') return publish('off');
    const bytes = Uint8Array.from(
      atob(vapid.replace(/-/g, '+').replace(/_/g, '/')),
      (c) => c.charCodeAt(0)
    );
    const existing = sub?.options.applicationServerKey;
    const rotated = existing && new Uint8Array(existing).join() !== bytes.join();
    if (sub && (result === 'repair' || rotated)) {
      await sub.unsubscribe();
      sub = null;
    }
    if (!sub) sub = await manager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
    if (result !== 'ready' || !previous || rotated) {
      const { endpoint, keys } = sub.toJSON();
      if (!endpoint || !keys) throw Error();
      const id = await subscribeToPushAction(
        { endpoint, keys: { auth: keys.auth, p256dh: keys.p256dh } },
        previous,
        !explicit && !!previous,
        { platform: detectWebPlatform(), permissionStatus: 'granted', isOnline: true }
      );
      localStorage.setItem(key, id);
      localStorage.setItem(transportKey, 'webpush');
    } else {
      void sendTelemetryHeartbeat();
    }
    publish('ready');
  } catch {
    publish('error');
  } finally {
    busy = false;
  }
}

export async function disablePush() {
  if (isNativeAndroidApp()) {
    try {
      if (nativeTokenCache) {
        await unsubscribeFromPushAction(`fcm:${nativeTokenCache}`);
      }
      await unregisterNativePushToken();
      nativeCleanup?.();
      nativeCleanup = null;
      nativeTokenCache = null;
      localStorage.removeItem(key);
      localStorage.removeItem(transportKey);
      publish('off');
    } catch {
      publish('error');
    }
    return;
  }

  if (!supported()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      try {
        if (!(await unsubscribeFromPushAction(sub.endpoint)).success) throw Error();
      } finally {
        await sub.unsubscribe();
      }
    }
    localStorage.removeItem(key);
    localStorage.removeItem(transportKey);
    publish('off');
  } catch {
    publish('error');
  }
}

export function useAdminPushRegister(enabled = true) {
  const router=useRouter();
  useEffect(()=>{
    if(!enabled)return;
    navigateAdmin=href=>router.push(href);
    return ()=>{navigateAdmin=undefined};
  },[enabled,router]);
  useEffect(() => {
    if (!enabled) return;
    const check = () => {
      if (!document.hidden) void syncPush(isNativeAndroidApp());
    };
    const offline = () => publish('offline');
    check();
    window.addEventListener('online', check);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', check);
    const timer = setInterval(() => {
      if (!document.hidden && navigator.onLine) {
        void sendTelemetryHeartbeat();
      }
    }, 90000);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', check);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', check);
    };
  }, [enabled]);
}
