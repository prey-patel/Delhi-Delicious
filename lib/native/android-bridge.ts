export interface NativeDeviceDiagnostics {
  platform: 'android' | 'web';
  permissionStatus: 'granted' | 'denied' | 'prompt' | 'unknown';
  notificationChannelsOk: boolean;
  batteryExempt: boolean | null;
  canUseFullScreenIntent: boolean | null;
  kdsAlwaysOn: boolean;
  kioskActive: boolean;
  lockTaskActive: boolean;
  lockTaskPermitted: boolean;
  manufacturer: string;
  model: string;
  osVersion: string;
  appVersion: string;
  appVersionCode?: number;
}

export interface NativeInstallerStatus {
  versionCode: number;
  versionName: string;
  canRequestPackageInstalls: boolean;
  isDebuggable: boolean;
}

export interface NativeUpdateDownloadResult {
  started: boolean;
  status: 'installing' | 'needs_permission' | 'signature_mismatch' | 'error';
  message?: string;
  versionCode?: number;
  versionName?: string;
}

export interface NativeSyncAlertPayload {
  alertKey: string;
  kind: string;
  entityId: string;
  title: string;
  body: string;
  clickPath: string;
  orderNumber?: string;
  orderType?: string;
  tableNumber?: string;
  escalated?: boolean;
  continuous?: boolean;
  repeatSec?: number;
  escalateSec?: number;
  sound?: string;
  volume?: number;
  vibrate?: boolean;
}

type CapacitorRuntime = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: Record<string, any>;
};

function getCapacitor(): CapacitorRuntime | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { Capacitor?: CapacitorRuntime }).Capacitor ?? null;
}

export function isNativeAndroidApp(): boolean {
  const cap = getCapacitor();
  return Boolean(cap?.isNativePlatform?.() && cap?.getPlatform?.() === 'android');
}

function getPlugin<T = any>(name: string): T | null {
  const cap = getCapacitor();
  if (!cap?.isNativePlatform?.()) return null;
  return (cap.Plugins?.[name] as T | undefined) ?? null;
}

export async function getNativeDeviceDiagnostics(): Promise<NativeDeviceDiagnostics | null> {
  if (!isNativeAndroidApp()) return null;
  const healthPlugin = getPlugin('DeviceHealth');
  if (!healthPlugin?.getDiagnostics) return null;
  try {
    return (await healthPlugin.getDiagnostics()) as NativeDeviceDiagnostics;
  } catch {
    return null;
  }
}

export async function requestNativeNotificationPermission(): Promise<
  'granted' | 'denied' | 'prompt' | 'unknown'
> {
  if (!isNativeAndroidApp()) return 'unknown';
  const healthPlugin = getPlugin('DeviceHealth');
  if (healthPlugin?.requestNotificationPermission) {
    try {
      const res = await healthPlugin.requestNotificationPermission();
      return res?.status || 'unknown';
    } catch {
      return 'unknown';
    }
  }
  const pushPlugin = getPlugin('PushNotifications');
  if (pushPlugin?.requestPermissions) {
    try {
      const res = await pushPlugin.requestPermissions();
      return res?.receive === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'unknown';
    }
  }
  return 'unknown';
}

export async function registerNativePushToken(
  onToken: (token: string) => void,
  onDeepLink?: (clickPath: string, payload: Record<string, any>) => void
): Promise<() => void> {
  if (!isNativeAndroidApp()) return () => {};
  const pushPlugin = getPlugin('PushNotifications');
  const alarmPlugin = getPlugin('OrderAlarm');
  const cleanups: Array<() => void> = [];

  if (pushPlugin) {
    try {
      const regHandle = await pushPlugin.addListener('registration', (ev: { value?: string }) => {
        if (ev?.value) onToken(ev.value);
      });
      cleanups.push(() => regHandle?.remove?.());

      const actionHandle = await pushPlugin.addListener(
        'pushNotificationActionPerformed',
        (ev: { notification?: { data?: Record<string, any> } }) => {
          const data = ev?.notification?.data || {};
          const clickPath = typeof data.clickPath === 'string' ? data.clickPath : '';
          if (clickPath && onDeepLink) {
            onDeepLink(clickPath, data);
          }
        }
      );
      cleanups.push(() => actionHandle?.remove?.());

      await pushPlugin.register();
    } catch (err) {
      console.warn('[Native Bridge] PushNotifications registration failed:', err);
    }
  }

  if (alarmPlugin?.getPendingDeepLink) {
    try {
      const pending = await alarmPlugin.getPendingDeepLink();
      if (pending?.clickPath && onDeepLink) {
        onDeepLink(String(pending.clickPath), pending);
      }
    } catch {
      // Ignore optional pending deep link check
    }
  }

  if (alarmPlugin?.addListener) {
    try {
      const intentHandle = await alarmPlugin.addListener(
        'notificationOpened',
        (data: Record<string, any>) => {
          if (typeof data?.clickPath === 'string' && onDeepLink) {
            onDeepLink(data.clickPath, data);
          }
        }
      );
      cleanups.push(() => intentHandle?.remove?.());
    } catch {
      // Ignore listener error
    }
  }

  return () => {
    for (const fn of cleanups) {
      try {
        fn();
      } catch {
        // Ignore cleanup errors
      }
    }
  };
}

export async function unregisterNativePushToken(): Promise<void> {
  if (!isNativeAndroidApp()) return;
  const pushPlugin = getPlugin('PushNotifications');
  try {
    await pushPlugin?.unregister?.();
  } catch {
    // Ignore unregister errors
  }
}

export async function enableNativeKdsMode(options?: {
  keepScreenOn?: boolean;
  lockTask?: boolean;
}): Promise<{ active: boolean; lockTaskActive: boolean; lockTaskPermitted: boolean } | null> {
  if (!isNativeAndroidApp()) return null;
  const kiosk = getPlugin('KdsKiosk');
  if (!kiosk?.enableKdsMode) return null;
  try {
    return await kiosk.enableKdsMode({
      keepScreenOn: options?.keepScreenOn ?? true,
      lockTask: options?.lockTask ?? true,
    });
  } catch {
    return null;
  }
}

export async function disableNativeKdsMode(): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  const kiosk = getPlugin('KdsKiosk');
  if (!kiosk?.disableKdsMode) return false;
  try {
    await kiosk.disableKdsMode();
    return true;
  } catch {
    return false;
  }
}

export async function getNativeKdsModeStatus(): Promise<{
  active: boolean;
  lockTaskActive: boolean;
  lockTaskPermitted: boolean;
} | null> {
  if (!isNativeAndroidApp()) return null;
  const kiosk = getPlugin('KdsKiosk');
  if (!kiosk?.getStatus) return null;
  try {
    return await kiosk.getStatus();
  } catch {
    return null;
  }
}

export async function syncNativeOrderAlarms(
  alerts: NativeSyncAlertPayload[],
  config?: {
    sound?: string;
    volume?: number;
    vibrate?: boolean;
    continuous?: boolean;
    repeatSec?: number;
    escalateSec?: number;
    complete?: boolean;
    requestStarted?: number;
    pruneMissing?: boolean;
    managedKinds?: string[];
  }
): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  const alarm = getPlugin('OrderAlarm');
  if (!alarm?.syncActiveAlerts) return false;
  try {
    await alarm.syncActiveAlerts({ alerts, config: config || {} });
    return true;
  } catch {
    return false;
  }
}

export async function acknowledgeNativeOrderAlarm(alertKey: string): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  const alarm = getPlugin('OrderAlarm');
  if (!alarm?.acknowledgeAlarm) return false;
  try {
    await alarm.acknowledgeAlarm({ alertKey });
    return true;
  } catch {
    return false;
  }
}

export async function triggerNativeTestAlarm(options?: {
  sound?: string;
  volume?: number;
  vibrate?: boolean;
  continuous?: boolean;
}): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  const alarm = getPlugin('OrderAlarm');
  if (!alarm?.startTestAlarm) return false;
  try {
    await alarm.startTestAlarm(options || {});
    return true;
  } catch {
    return false;
  }
}

export async function stopNativeTestAlarm(): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  const alarm = getPlugin('OrderAlarm');
  if (!alarm?.stopTestAlarm) return false;
  try {
    await alarm.stopTestAlarm();
    return true;
  } catch {
    return false;
  }
}

export async function openNativeBatterySettings(): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  const health = getPlugin('DeviceHealth');
  if (!health?.openBatteryOptimizationSettings) return false;
  try {
    await health.openBatteryOptimizationSettings();
    return true;
  } catch {
    return false;
  }
}

export async function openNativeNotificationSettings(): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  const health = getPlugin('DeviceHealth');
  if (!health?.openNotificationSettings) return false;
  try {
    await health.openNotificationSettings();
    return true;
  } catch {
    return false;
  }
}

export async function getNativeInstallerStatus(): Promise<NativeInstallerStatus | null> {
  if (!isNativeAndroidApp()) return null;
  const updater = getPlugin('AppUpdater');
  if (!updater?.getInstallerStatus) return null;
  try {
    return (await updater.getInstallerStatus()) as NativeInstallerStatus;
  } catch {
    return null;
  }
}

export async function openNativeInstallPermissionSettings(): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  const updater = getPlugin('AppUpdater');
  if (!updater?.openInstallPermissionSettings) return false;
  try {
    await updater.openInstallPermissionSettings();
    return true;
  } catch {
    return false;
  }
}

export async function subscribeNativeUpdateProgress(
  onProgress: (ev: { percent: number; downloadedBytes: number; totalBytes: number }) => void
): Promise<() => void> {
  if (!isNativeAndroidApp()) return () => {};
  const updater = getPlugin('AppUpdater');
  if (!updater?.addListener) return () => {};
  try {
    const handle = await updater.addListener(
      'updateProgress',
      (data: { percent?: number; downloadedBytes?: number; totalBytes?: number }) => {
        onProgress({
          percent: typeof data?.percent === 'number' ? data.percent : -1,
          downloadedBytes: typeof data?.downloadedBytes === 'number' ? data.downloadedBytes : 0,
          totalBytes: typeof data?.totalBytes === 'number' ? data.totalBytes : 0,
        });
      }
    );
    return () => {
      try {
        void handle?.remove?.();
      } catch {
        // Ignore cleanup errors
      }
    };
  } catch {
    return () => {};
  }
}

export async function downloadAndInstallNativeUpdate(options: {
  downloadUrl: string;
  sha256?: string | null;
  versionCode?: number;
}): Promise<NativeUpdateDownloadResult> {
  if (!isNativeAndroidApp()) {
    return { started: false, status: 'error', message: 'Not running inside Android app' };
  }
  const updater = getPlugin('AppUpdater');
  if (!updater?.downloadAndInstall) {
    return {
      started: false,
      status: 'error',
      message: 'This installed APK build does not include the built-in updater yet.',
    };
  }
  try {
    const res = await updater.downloadAndInstall({
      downloadUrl: options.downloadUrl,
      sha256: options.sha256 || '',
      versionCode: options.versionCode || 0,
    });
    return {
      started: Boolean(res?.started),
      status: res?.status || (res?.started ? 'installing' : 'error'),
      message: res?.message,
      versionCode: res?.versionCode,
      versionName: res?.versionName,
    };
  } catch (err) {
    return {
      started: false,
      status: 'error',
      message: err instanceof Error ? err.message : 'APK update download failed',
    };
  }
}
