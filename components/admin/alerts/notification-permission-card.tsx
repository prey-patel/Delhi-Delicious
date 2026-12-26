'use client';

import Link from 'next/link';
import { useLocale } from 'next-intl';
import { useEffect, useState } from 'react';
import { BatteryWarning, Bell, Download, RefreshCw, Volume2, VolumeX, Smartphone } from 'lucide-react';
import { useDeviceStatus, syncPush, disablePush } from '@/hooks/use-admin-push-register';
import { testDevice } from '@/app/admin/notifications/actions';
import { useNativeAppUpdate } from './app-update-banner';
import {
  getNativeDeviceDiagnostics,
  isNativeAndroidApp,
  openNativeBatterySettings,
  openNativeNotificationSettings,
  stopNativeTestAlarm,
  triggerNativeTestAlarm,
  type NativeDeviceDiagnostics,
} from '@/lib/native/android-bridge';

interface Props {
  soundEnabled: boolean;
  onToggleSound: () => void;
  onUnlockAudio: () => void;
  alertType: 'admin' | 'kds';
}

export function PushWarning() {
  const state = useDeviceStatus();
  const pl = useLocale() === 'pl';
  if (state === 'checking' || state === 'ready') return null;
  return (
    <Link
      className="block rounded-lg bg-amber-100 p-3 text-sm text-amber-950"
      href="/admin/settings#notifications"
    >
      {pl
        ? 'Powiadomienia w tle nieaktywne. Sprawdź ustawienia →'
        : 'Background alerts unavailable. Check settings →'}
    </Link>
  );
}

export default function NotificationPermissionCard({
  soundEnabled,
  onToggleSound,
  onUnlockAudio,
}: Props) {
  const pl = useLocale() === 'pl';
  const state = useDeviceStatus();
  const nativeAndroid = typeof window !== 'undefined' && isNativeAndroidApp();
  const [test, setTest] = useState('');
  const [diag, setDiag] = useState<NativeDeviceDiagnostics | null>(null);
  const [alarmTesting, setAlarmTesting] = useState(false);
  const [updateCheckedManually, setUpdateCheckedManually] = useState(false);
  const {
    installer,
    latest,
    hasUpdate,
    checking: checkingUpdate,
    downloading: downloadingUpdate,
    progressPct,
    errorMsg: updateError,
    checkForUpdate,
    installUpdate,
  } = useNativeAppUpdate();

  useEffect(() => {
    if (!nativeAndroid) return;
    void getNativeDeviceDiagnostics().then(setDiag);
  }, [nativeAndroid, state]);

  const notes: Record<string, string> = {
    checking: pl ? 'Sprawdzanie…' : 'Checking…',
    ready: nativeAndroid
      ? pl
        ? 'Urządzenie Android zarejestrowane (FCM)'
        : 'Native Android device registered (FCM)'
      : pl
        ? 'Urządzenie zarejestrowane (Web Push)'
        : 'Registered on this device (Web Push)',
    off: pl ? 'Powiadomienia w tle wyłączone' : 'Background alerts are off',
    unsupported: pl
      ? 'Użyj HTTPS. Na iPhonie dodaj stronę do ekranu początkowego i uruchom ją z ikony.'
      : 'Use HTTPS. On iPhone, add to Home Screen and reopen from the icon.',
    blocked: pl
      ? 'Zezwól na powiadomienia w ustawieniach urządzenia i przeglądarki.'
      : 'Allow notifications in browser and device settings.',
    configuration: pl
      ? 'Brak kluczy powiadomień (VAPID/FCM) na serwerze.'
      : 'Server push keys (VAPID/FCM) are missing.',
    offline: pl ? 'Brak połączenia z internetem' : 'Offline. Check your internet connection.',
    error: pl
      ? 'Nie udało się potwierdzić rejestracji. Spróbuj ponownie.'
      : 'Could not verify registration. Try again.',
  };

  async function send(immediate = false) {
    setTest(
      immediate
        ? pl
          ? 'Wysyłanie testu teraz…'
          : 'Sending immediate test…'
        : pl
          ? 'Zablokuj ekran teraz…'
          : 'Lock your screen now…'
    );
    try {
      await testDevice(localStorage.getItem('dd-push-id') || '', immediate);
      setTest(
        immediate
          ? pl
            ? 'Testowe powiadomienie wysłane.'
            : 'Immediate test notification dispatched.'
          : pl
            ? 'Test w kolejce. Zablokuj ekran na 15 s.'
            : 'Test queued. Lock your screen for 15 seconds.'
      );
    } catch {
      setTest(
        pl
          ? 'Test nieudany. Spróbuj za 10 s.'
          : 'Test failed. Retry in 10 seconds.'
      );
      void syncPush();
    }
  }

  async function toggleTestAlarm() {
    if (!nativeAndroid) return;
    if (alarmTesting) {
      await stopNativeTestAlarm();
      setAlarmTesting(false);
      setTest(pl ? 'Alarm testowy zatrzymany.' : 'Test alarm stopped.');
    } else {
      let continuous = true;
      let vol = 95;
      try {
        continuous = localStorage.getItem('dd-android-alarm-mode') !== 'interval';
        vol = Number(localStorage.getItem('dd-alarm-volume') || 95);
      } catch {
        // Ignore storage read errors
      }
      const ok = await triggerNativeTestAlarm({
        sound: 'high-chime',
        volume: Number.isFinite(vol) ? vol : 95,
        vibrate: true,
        continuous,
      });
      setAlarmTesting(ok);
      setTest(
        ok
          ? pl
            ? 'Głośny alarm testowy aktywny.'
            : 'Loud native test alarm active.'
          : pl
            ? 'Nie udało się uruchomić alarmu.'
            : 'Unable to start native test alarm.'
      );
    }
  }

  const button =
    'inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold';

  return (
    <div className="space-y-3 py-3 text-sm">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={button}
          aria-pressed={soundEnabled}
          onClick={() => {
            if (!soundEnabled) onUnlockAudio();
            onToggleSound();
          }}
        >
          {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
          {pl ? 'Alarm w urządzeniu' : 'Device alarm'} · {soundEnabled ? 'ON' : 'OFF'}
        </button>

        {nativeAndroid && diag && (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <Smartphone size={14} />
            {diag.manufacturer} {diag.model} · Android {diag.osVersion} · v{installer?.versionName || diag.appVersion}
          </span>
        )}
      </div>

      <p
        role="status"
        className={
          state === 'ready' ? 'font-medium text-emerald-700 dark:text-emerald-300' : 'rounded-lg bg-amber-100 p-3 text-amber-950'
        }
      >
        {notes[state]}
      </p>

      {nativeAndroid && diag && diag.batteryExempt === false && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-50 p-3 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-semibold">
            <BatteryWarning size={16} />
            {pl
              ? 'Optymalizacja baterii jest włączona — może blokować alarmy w tle.'
              : 'Battery optimization is enabled — background order alarms may be delayed.'}
          </span>
          <button
            type="button"
            onClick={() => void openNativeBatterySettings()}
            className="rounded-md bg-amber-900 text-white px-3 py-1.5 font-bold"
          >
            {pl ? 'Wyłącz ograniczenia baterii' : 'Set Battery Unrestricted'}
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {state === 'ready' ? (
          <>
            <button type="button" className={button} onClick={() => void send(true)}>
              {pl ? 'Wyślij test teraz' : 'Send instant test'}
            </button>
            <button type="button" className={button} onClick={() => void send(false)}>
              {pl ? 'Test za 6–15 s (ekran zablokowany)' : 'Delayed test (6–15s)'}
            </button>
            {nativeAndroid && (
              <button type="button" className={button} onClick={() => void toggleTestAlarm()}>
                <Volume2 size={16} />
                {alarmTesting
                  ? pl
                    ? 'Zatrzymaj alarm'
                    : 'Stop test alarm'
                  : pl
                    ? 'Test głośnego alarmu'
                    : 'Test loud alarm'}
              </button>
            )}
            {nativeAndroid && (
              <button
                type="button"
                className={button}
                disabled={checkingUpdate || downloadingUpdate}
                onClick={() => {
                  setUpdateCheckedManually(true);
                  void (hasUpdate ? installUpdate() : checkForUpdate(true));
                }}
              >
                {hasUpdate ? (
                  <Download size={16} />
                ) : (
                  <RefreshCw size={16} className={checkingUpdate ? 'animate-spin' : ''} />
                )}
                {downloadingUpdate
                  ? pl
                    ? `Pobieranie ${progressPct ?? 0}%`
                    : `Downloading ${progressPct ?? 0}%`
                  : hasUpdate && latest
                    ? pl
                      ? `Aktualizuj do v${latest.versionName}`
                      : `Update to v${latest.versionName}`
                    : checkingUpdate
                      ? pl
                        ? 'Sprawdzanie...'
                        : 'Checking...'
                      : updateCheckedManually
                        ? pl
                          ? `Aktualna (v${installer?.versionName || diag?.appVersion || '1.0'})`
                          : `Up to date (v${installer?.versionName || diag?.appVersion || '1.0'})`
                        : pl
                          ? 'Sprawdź aktualizację'
                          : 'Check for update'}
              </button>
            )}
            <button type="button" className={button} onClick={() => void disablePush()}>
              {pl ? 'Wyłącz powiadomienia' : 'Disable push'}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className={button}
              disabled={['checking', 'unsupported', 'offline', 'configuration'].includes(state)}
              onClick={() => void syncPush(true)}
            >
              <Bell size={16} />
              {pl ? 'Włącz powiadomienia' : 'Enable notifications'}
            </button>
            {nativeAndroid && state === 'blocked' && (
              <button
                type="button"
                className={button}
                onClick={() => void openNativeNotificationSettings()}
              >
                {pl ? 'Ustawienia Androida' : 'Open Android Settings'}
              </button>
            )}
          </>
        )}
      </div>
      {test && <p role="status" className="text-xs font-semibold">{test}</p>}
      {nativeAndroid && updateError && (
        <p role="alert" className="text-xs font-semibold text-red-600 dark:text-red-400">
          {updateError}
        </p>
      )}
    </div>
  );
}
