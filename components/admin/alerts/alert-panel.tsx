'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale } from 'next-intl';
import {
  Activity,
  BatteryWarning,
  Bell,
  CheckCircle2,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Trash2,
  Volume2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  getAlertPanel,
  updateDevice,
  setSchedule,
  testDevice,
} from '@/app/admin/notifications/actions';
import { setKioskPinAction } from '@/app/admin/kds/kiosk-actions';
import { useDeviceStatus, syncPush } from '@/hooks/use-admin-push-register';
import { normalize } from '@/lib/push/policy';
import {
  getNativeDeviceDiagnostics,
  isNativeAndroidApp,
  openNativeBatterySettings,
  openNativeNotificationSettings,
  stopNativeTestAlarm,
  triggerNativeTestAlarm,
  type NativeDeviceDiagnostics,
} from '@/lib/native/android-bridge';
import { useAdminAlerts } from './admin-alerts-context';
import NotificationPermissionCard from './notification-permission-card';

type Panel = Awaited<ReturnType<typeof getAlertPanel>>;
const button =
  'inline-flex items-center gap-1.5 border rounded-lg px-3.5 py-2 font-semibold text-xs hover:bg-muted/60 transition-colors';

function isDeviceOnline(device: Panel['devices'][number]): boolean {
  if (!device.is_active) return false;
  if (!device.last_heartbeat_at) return Boolean(device.is_online);
  return Boolean(device.is_online) && Date.now() - Date.parse(device.last_heartbeat_at) < 210_000;
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'acknowledged':
      return 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30';
    case 'displayed':
    case 'received':
    case 'sent':
      return 'bg-blue-500/15 text-blue-700 border-blue-500/30';
    case 'queued':
    case 'pending':
      return 'bg-amber-500/15 text-amber-800 border-amber-500/30';
    case 'failed':
      return 'bg-red-500/15 text-red-700 border-red-500/30';
    default:
      return 'bg-muted text-muted-foreground border-border';
  }
}

export default function AlertPanel() {
  const pl = useLocale() === 'pl';
  const state = useDeviceStatus();
  const nativeAndroid = typeof window !== 'undefined' && isNativeAndroidApp();
  const { soundEnabled, toggleSound, unlockAudio, soundSetting } = useAdminAlerts();
  const [panel, setPanel] = useState<Panel>();
  const [diag, setDiag] = useState<NativeDeviceDiagnostics | null>(null);
  const [notice, setNotice] = useState('');
  const [volume, setVolume] = useState(95);
  const [device, setDevice] = useState('');
  const [newPin, setNewPin] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [alarmTesting, setAlarmTesting] = useState(false);

  const load = useCallback(async () => {
    try {
      setDevice(localStorage.getItem('dd-push-id') || '');
      const [panelData, nativeDiag] = await Promise.all([
        getAlertPanel(),
        nativeAndroid ? getNativeDeviceDiagnostics() : Promise.resolve(null),
      ]);
      setPanel(panelData);
      const mine=panelData.devices.find(d=>d.id===localStorage.getItem('dd-push-id') && d.user_id===panelData.userId);
      const saved=normalize(mine?.preferences || {});
      setVolume(saved.overrideVolume?saved.volume:panelData.config.default_volume ?? 95);
      setDiag(nativeDiag);
    } catch {
      setNotice(
        pl
          ? 'Sprawdź konfigurację bazy danych lub uruchom migrację.'
          : 'Cannot load notification health panel. Verify database migration.'
      );
    }
  }, [pl, nativeAndroid]);

  useEffect(() => {
    setVolume(Number(localStorage.getItem('dd-alarm-volume') || 95));
    void load();
  }, [state, load]);

  async function save(action: Promise<unknown>, okMsg?: string) {
    try {
      await action;
      setNotice(okMsg || (pl ? 'Zapisano' : 'Saved'));
      await syncPush();
      await load();
    } catch (e: any) {
      setNotice(e?.message || (pl ? 'Nie udało się zapisać' : 'Unable to save changes'));
    }
  }

  async function handleSaveKioskPin(e: React.FormEvent) {
    e.preventDefault();
    setPinBusy(true);
    try {
      const res = await setKioskPinAction(newPin);
      if (res.success) {
        setNewPin('');
        setNotice(pl ? 'Kod PIN kiosku KDS zapisany.' : 'KDS Kiosk 6-digit PIN updated.');
        await load();
      } else {
        setNotice(res.error || 'Failed to save PIN');
      }
    } finally {
      setPinBusy(false);
    }
  }

  async function handleToggleLoudAlarm() {
    if (!nativeAndroid) return;
    if (alarmTesting) {
      await stopNativeTestAlarm();
      setAlarmTesting(false);
      setNotice(pl ? 'Alarm testowy zatrzymany.' : 'Test alarm stopped.');
    } else {
      const mode = panel?.config.androidAlarmMode || 'continuous';
      const ok = await triggerNativeTestAlarm({
        sound: soundSetting,
        volume,
        vibrate: panel?.config.vibration_enabled ?? true,
        continuous: mode !== 'interval',
      });
      setAlarmTesting(ok);
      setNotice(ok ? (pl ? 'Alarm testowy dzwoni…' : 'Loud native test alarm active…') : 'Unable to start test alarm');
    }
  }

  const current = panel?.devices.find(
    (d) => d.id === device && d.user_id === panel.userId && d.is_active
  );
  const prefs = normalize(current?.preferences || {});
  const labels = {
    orders: pl ? 'Nowe zamówienia' : 'New orders',
    tableService: pl ? 'Wezwania stolika (kelner/rachunek)' : 'Table waiter & bill calls',
    delivery: pl ? 'Gotowe dostawy (kierowcy)' : 'Ready delivery pickups',
    cancellations: pl ? 'Anulowania' : 'Cancellations',
    reservations: pl ? 'Rezerwacje' : 'Reservations',
    vibration: pl ? 'Wibracje, jeśli dostępne' : 'Vibrate where supported',
    backup: pl ? 'Urządzenie zapasowe (po 60 s)' : 'Backup device (joins at 60s)',
  };
  const fields = Object.keys(labels) as Array<keyof typeof labels>;
  const date = (v: string | null | undefined) =>
    v ? new Date(v).toLocaleString(pl ? 'pl-PL' : 'en-GB') : '—';

  const activeDevices = (panel?.devices || []).filter((d) => d.is_active);
  const onlineCount = activeDevices.filter(isDeviceOnline).length;
  const failedLogs = (panel?.logs || []).filter((l) => l.status === 'failed');

  return (
    <section className="space-y-6 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Activity className="w-5 h-5 text-primary" />
            {pl ? 'Centrum powiadomień i urządzeń' : 'Notification & Device Health'}
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {pl
              ? 'Zarządzaj aplikacją Android, FCM, Web Push, trybem KDS oraz statusem dostarczeń.'
              : 'Manage Android app devices, FCM & Web Push delivery lifecycle, KDS Kiosk lock, and alarm schedules.'}
          </p>
        </div>
        <button type="button" className={button} onClick={() => void load()}>
          <RefreshCw size={14} />
          {pl ? 'Odśwież' : 'Refresh'}
        </button>
      </div>

      {/* Infrastructure readiness summary */}
      {panel && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border p-3 bg-card">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-bold">
              {pl ? 'Urządzenia online' : 'Devices Online'}
            </p>
            <p className="text-2xl font-bold mt-1">
              {onlineCount} <span className="text-xs font-normal text-muted-foreground">/ {activeDevices.length}</span>
            </p>
          </div>
          <div className="rounded-xl border p-3 bg-card">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-bold">
              Firebase FCM
            </p>
            <p className={`text-sm font-bold mt-2 ${panel.fcmConfigured ? 'text-emerald-600' : 'text-amber-700'}`}>
              {panel.fcmConfigured
                ? pl
                  ? 'Skonfigurowane'
                  : 'Configured'
                : pl
                  ? 'Wymaga kluczy'
                  : 'Needs credentials'}
            </p>
          </div>
          <div className="rounded-xl border p-3 bg-card">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-bold">
              {pl ? 'Kolejka retry' : 'Active Queue'}
            </p>
            <p className="text-2xl font-bold mt-1">{panel.pendingJobs.length}</p>
          </div>
          <div className="rounded-xl border p-3 bg-card">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-bold">
              {pl ? 'Ostatnie błędy' : 'Recent Failures'}
            </p>
            <p className={`text-2xl font-bold mt-1 ${failedLogs.length > 0 ? 'text-red-600' : ''}`}>
              {failedLogs.length}
            </p>
          </div>
        </div>
      )}

      {/* Current Device Controls */}
      <div className="rounded-xl border p-4 bg-card space-y-3">
        <h3 className="font-bold flex items-center gap-2">
          <Bell size={16} />
          {pl ? 'To urządzenie' : 'This Device'}
        </h3>
        <NotificationPermissionCard
          alertType="admin"
          soundEnabled={soundEnabled}
          onToggleSound={toggleSound}
          onUnlockAudio={unlockAudio}
        />

        {nativeAndroid && diag && (
          <div className="grid sm:grid-cols-3 gap-2 pt-2 border-t text-xs">
            <div>
              <strong>{pl ? 'Tryb KDS Always-On:' : 'KDS Always-On:'}</strong>{' '}
              {diag.kdsAlwaysOn ? 'Active' : 'Inactive'}
            </div>
            <div>
              <strong>{pl ? 'Kiosk Lock Task:' : 'Kiosk Lock Task:'}</strong>{' '}
              {diag.lockTaskActive ? 'Locked' : diag.kioskActive ? 'Immersive' : 'Off'}
            </div>
            <div>
              <strong>{pl ? 'Bateria:' : 'Battery:'}</strong>{' '}
              {diag.batteryExempt === true ? 'Unrestricted' : diag.batteryExempt === false ? 'Restricted' : 'Unknown'}
            </div>
          </div>
        )}

        <label className="block pt-2 border-t">
          {pl ? 'Głośność alarmu na tym urządzeniu' : 'Device alarm volume'} · {volume}%
          <input
            className="block mt-2 w-full"
            type="range"
            min="10"
            max="100"
            step="5"
            value={volume}
            onChange={(e) => {
              setVolume(Number(e.target.value));
              localStorage.setItem('dd-alarm-volume', e.target.value);
            }}
          />
        </label>

        {nativeAndroid && (
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" className={button} onClick={() => void handleToggleLoudAlarm()}>
              <Volume2 size={14} />
              {alarmTesting ? 'Stop loud alarm test' : 'Test loud repeating alarm'}
            </button>
            <button type="button" className={button} onClick={() => void openNativeBatterySettings()}>
              <BatteryWarning size={14} />
              {pl ? 'Optymalizacja baterii' : 'Battery Optimization Settings'}
            </button>
            <button type="button" className={button} onClick={() => void openNativeNotificationSettings()}>
              <Bell size={14} />
              {pl ? 'Kanały powiadomień Android' : 'Android Notification Channels'}
            </button>
          </div>
        )}
      </div>

      {notice && (
        <p role="status" className="rounded-lg bg-primary/10 border border-primary/20 px-4 py-2.5 font-semibold text-xs">
          {notice}
        </p>
      )}

      {/* Per-device preference form */}
      {current && state === 'ready' && (
        <form
          className="space-y-3 rounded-xl border p-4 bg-card"
          key={device}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const next = { ...prefs,volume,overrideVolume:volume!==(panel?.config.default_volume ?? 95) };
            for (const field of fields) {
              if (typeof next[field] === 'boolean') {
                (next[field] as boolean) = f.has(field);
              }
            }
            void save(updateDevice(device, next, String(f.get('label'))));
          }}
        >
          <label className="block font-semibold">
            {pl ? 'Nazwa tego urządzenia' : 'Device name'}
            <input
              name="label"
              required
              className="mt-1.5 block w-full border rounded-lg p-2 bg-background"
              maxLength={40}
              defaultValue={current.device_label || ''}
            />
          </label>
          <div className="grid sm:grid-cols-2 gap-2">
            {fields.map((k) => (
              <label key={k} className="flex items-center gap-2">
                <input type="checkbox" name={k} defaultChecked={Boolean(prefs[k])} />
                {labels[k]}
              </label>
            ))}
          </div>
          <button className={button}>{pl ? 'Zapisz urządzenie' : 'Save device preferences'}</button>
        </form>
      )}

      {/* Android Setup & Battery Guidance */}
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-2 text-xs">
        <h3 className="font-bold text-sm flex items-center gap-2">
          <ShieldAlert size={16} className="text-amber-600" />
          {pl ? 'Konfiguracja urządzeń Android (wymagana dla 100% niezawodności)' : 'Android Device Setup & Battery Guidance'}
        </h3>
        <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
          <li>
            <strong>Battery Optimization:</strong> Set <em>Settings → Apps → Delhi Delicious → Battery → Unrestricted</em> (mandatory on Samsung, Xiaomi, Oppo, OnePlus so Android never delays background alarms).
          </li>
          <li>
            <strong>Xiaomi / MIUI / HyperOS:</strong> Also enable <em>Autostart</em> in App Info so KDS can restore automatically after reboot.
          </li>
          <li>
            <strong>Do Not Disturb & Sound:</strong> Keep Notification & Alarm volume up; on Android 14+, allow <em>Full-screen intents</em> if prompted for locked-screen popups.
          </li>
          <li>
            <strong>Android Force-Stop Limitation:</strong> If an operator manually clicks <em>Force Stop</em> in Android System Settings, Android blocks all background services & FCM delivery until the app is opened again. Use normal Minimize/Lock instead.
          </li>
        </ul>
      </div>

      {panel && (
        <>
          {/* Team Escalation & Schedule */}
          <form
            className="space-y-3 rounded-xl border p-4 bg-card"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const androidAlarmMode =
                String(f.get('androidAlarmMode')) === 'interval' ? 'interval' : 'continuous';
              try {
                localStorage.setItem('dd-android-alarm-mode', androidAlarmMode);
              } catch {
                // Ignore storage errors
              }
              void save(
                setSchedule(Number(f.get('interval')), Number(f.get('owner')), {
                  kdsRepeatSec: Number(f.get('kdsRepeat')),
                  vibrationEnabled: f.has('vibrationEnabled'),
                  defaultVolume: Number(f.get('defaultVolume')),
                  androidAlarmMode,
                })
              );
            }}
          >
            <h3 className="font-bold">
              {pl ? 'Harmonogram przypomnień i eskalacji' : 'Repeating Alarm & Escalation Rules'}
            </h3>
            <p className="text-xs text-muted-foreground">
              {pl
                ? 'Domyślnie: ciągły alarm w aplikacji Android aż do obsługi zamówienia, przypomnienia push w tle co 30 s i eskalacja do menedżera po 60 s.'
                : 'Default: continuous alarm loop on Android until handled, background push reminders every 30s, and manager/owner escalation at 60s.'}
            </p>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block sm:col-span-2">
                {pl ? 'Tryb dźwięku alarmu w aplikacji Android' : 'Android app alarm playback'}
                <select
                  className="mt-1 block w-full border rounded-lg p-2 bg-background"
                  name="androidAlarmMode"
                  disabled={!panel.manager}
                  defaultValue={panel.config.androidAlarmMode ?? 'continuous'}
                >
                  <option value="continuous">
                    {pl
                      ? 'Ciągła pętla bez przerw aż do obsługi (Zalecane)'
                      : 'Continuous loop until handled — no silent gaps (Recommended)'}
                  </option>
                  <option value="interval">
                    {pl
                      ? 'Krótkie dzwonki według harmonogramu push (15s–120s)'
                      : 'Timed bursts at background push interval (15s–120s)'}
                  </option>
                </select>
              </label>
              <label className="block">
                {pl ? 'Przypomnienie push zamówień co' : 'Background order push reminder'}
                <select
                  className="mt-1 block w-full border rounded-lg p-2 bg-background"
                  name="interval"
                  disabled={!panel.manager}
                  defaultValue={panel.config.interval_sec}
                >
                  {[15, 30, 45, 60, 120].map((v) => (
                    <option key={v} value={v}>
                      {v}s
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                {pl ? 'Powtarzanie KDS co' : 'KDS ticket repeat interval'}
                <select
                  className="mt-1 block w-full border rounded-lg p-2 bg-background"
                  name="kdsRepeat"
                  disabled={!panel.manager}
                  defaultValue={panel.config.kds_repeat_sec ?? 30}
                >
                  {[15, 30, 45, 60, 120].map((v) => (
                    <option key={v} value={v}>
                      {v}s
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                {pl ? 'Eskalacja do właściciela/menedżera po' : 'Escalate to manager/owner after'}
                <select
                  className="mt-1 block w-full border rounded-lg p-2 bg-background"
                  name="owner"
                  disabled={!panel.manager}
                  defaultValue={panel.config.owner_sec}
                >
                  {[30, 60, 90, 120, 180].map((v) => (
                    <option key={v} value={v}>
                      {v}s
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                {pl ? 'Domyślna głośność (%)' : 'Default native alarm volume (%)'}
                <input
                  type="number"
                  min={10}
                  max={100}
                  name="defaultVolume"
                  disabled={!panel.manager}
                  defaultValue={panel.config.default_volume ?? 95}
                  className="mt-1 block w-full border rounded-lg p-2 bg-background"
                />
              </label>
            </div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                name="vibrationEnabled"
                disabled={!panel.manager}
                defaultChecked={panel.config.vibration_enabled ?? true}
              />
              {pl ? 'Domyślna wibracja dla alertów zespołu' : 'Enable vibration for urgent team alerts'}
            </label>
            {panel.manager && (
              <button className={button}>{pl ? 'Zapisz harmonogram' : 'Save alert schedule'}</button>
            )}
          </form>

          {/* KDS Kiosk 6-Digit Manager PIN */}
          {panel.manager && (
            <form onSubmit={handleSaveKioskPin} className="space-y-3 rounded-xl border p-4 bg-card">
              <h3 className="font-bold flex items-center gap-2">
                <Lock size={16} />
                {pl ? 'Kod PIN trybu kiosku KDS (6 cyfr)' : 'KDS Kiosk Exit PIN (6-Digit)'}
              </h3>
              <p className="text-xs text-muted-foreground">
                {panel.config.hasKioskPin
                  ? pl
                    ? `PIN ustawiony (ostatnia zmiana: ${date(panel.config.kiosk_pin_updated_at)}). Menedżerowie zawsze mogą też użyć hasła.`
                    : `PIN configured (updated ${date(panel.config.kiosk_pin_updated_at)}). Manager password fallback is always enabled.`
                  : pl
                    ? 'Brak ustawionego PIN-u. Ustaw 6-cyfrowy PIN, aby umożliwić szybkie odblokowanie kiosku KDS.'
                    : 'No PIN configured yet. Set a 6-digit PIN so managers can exit KDS Kiosk Mode cleanly.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-digit PIN (e.g. 482910)"
                  className="border rounded-lg px-3 py-2 bg-background font-mono tracking-widest w-56"
                />
                <button type="submit" disabled={pinBusy || newPin.length !== 6} className={button}>
                  <KeyRound size={14} />
                  {pinBusy ? (pl ? 'Zapisywanie…' : 'Saving…') : pl ? 'Ustaw 6-cyfrowy PIN' : 'Set 6-Digit PIN'}
                </button>
              </div>
            </form>
          )}

          {/* Connected Devices Table */}
          <div className="space-y-3 rounded-xl border p-4 bg-card">
            <h3 className="font-bold">
              {pl ? 'Zarejestrowane urządzenia' : 'Connected Devices'} · {panel.devices.length}
            </h3>
            <div className="space-y-2">
              {panel.devices.map((d) => {
                const online = isDeviceOnline(d);
                return (
                  <div
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Smartphone size={15} className="text-primary" />
                        <strong>{d.device_label || d.device_model || 'Device'}</strong>
                        <span className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase bg-muted">
                          {d.role} · {(d.transport || 'webpush').toUpperCase()}
                        </span>
                        {d.is_active ? (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              online ? 'bg-emerald-500/15 text-emerald-700' : 'bg-amber-500/15 text-amber-800'
                            }`}
                          >
                            {online ? <Wifi size={11} /> : <WifiOff size={11} />}
                            {online ? 'Online' : 'Idle / Offline'}
                          </span>
                        ) : (
                          <span className="rounded-full bg-red-500/10 text-red-700 px-2 py-0.5 text-[10px] font-bold">
                            {d.disabled_reason === 'expired' ? 'Expired' : 'Removed'}
                          </span>
                        )}
                        {d.kds_always_on && (
                          <span className="rounded-full bg-purple-500/15 text-purple-700 px-2 py-0.5 text-[10px] font-bold">
                            KDS Always-On
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Permission: <b>{d.permission_status || 'unknown'}</b>
                        {d.platform === 'android' && (
                          <>
                            {' '}
                            · Battery:{' '}
                            <b>
                              {d.battery_exempt === true
                                ? 'Unrestricted'
                                : d.battery_exempt === false
                                  ? 'Restricted'
                                  : 'Unknown'}
                            </b>
                          </>
                        )}{' '}
                        · Heartbeat: {date(d.last_heartbeat_at || d.last_used_at || d.created_at)}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Last sent: {date(d.last_notification_sent_at)} · Last ack:{' '}
                        {date(d.last_acknowledged_at)}
                      </p>
                    </div>
                    {d.is_active && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className={button}
                          onClick={() =>
                            void save(
                              testDevice(d.id, true),
                              pl ? 'Wysłano powiadomienie testowe.' : 'Test notification dispatched.'
                            )
                          }
                        >
                          <CheckCircle2 size={14} />
                          {pl ? 'Test' : 'Test'}
                        </button>
                        <button
                          type="button"
                          className={button}
                          onClick={() => {
                            if (
                              confirm(
                                pl
                                  ? 'Usunąć powiadomienia na tym urządzeniu?'
                                  : 'Remove alerts on this device?'
                              )
                            ) {
                              void save(updateDevice(d.id, null));
                            }
                          }}
                        >
                          <Trash2 size={14} />
                          {pl ? 'Usuń' : 'Remove'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Active Retry Queue */}
          {panel.pendingJobs.length > 0 && (
            <div className="space-y-2 rounded-xl border p-4 bg-card">
              <h3 className="font-bold">
                {pl ? 'Kolejka powiadomień i ponowień' : 'Active Alert Queue & Retries'} ·{' '}
                {panel.pendingJobs.length}
              </h3>
              {panel.pendingJobs.map((job) => (
                <div key={job.id} className="flex flex-wrap justify-between text-xs border-b pb-1.5">
                  <span>
                    <b>{job.kind}</b> · {job.entity_id.slice(0, 8)} · attempt #{job.attempt + 1}
                  </span>
                  <span className="text-muted-foreground">
                    Next run: {date(job.due_at)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Lifecycle Logs */}
          <div className="space-y-2 rounded-xl border p-4 bg-card">
            <div className="flex justify-between items-center">
              <h3 className="font-bold">
                {pl ? 'Historia cyklu powiadomień' : 'Notification Lifecycle Logs'}
              </h3>
              <span className="text-xs text-muted-foreground">
                {pl ? 'Ostatnie uruchomienie harmonogramu:' : 'Scheduler heartbeat:'}{' '}
                {date(panel.config.last_run)}
              </span>
            </div>
            <div className="space-y-2 max-h-96 overflow-auto">
              {panel.logs.map((l) => (
                <div key={l.id} className="border-b pb-2 text-xs space-y-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <b>{l.metadata?.kind || 'alert'}</b> ·{' '}
                      {(l.transport || 'webpush').toUpperCase()} ·{' '}
                      {l.metadata?.subscriptionId?.slice(0, 6) || '—'}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${statusBadgeClass(
                        l.status
                      )}`}
                    >
                      {l.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-muted-foreground flex flex-wrap gap-x-3">
                    <span>Queued: {date(l.queued_at || l.created_at)}</span>
                    {l.sent_at && <span>Sent: {date(l.sent_at)}</span>}
                    {l.received_at && <span>Received: {date(l.received_at)}</span>}
                    {l.displayed_at && <span>Displayed: {date(l.displayed_at)}</span>}
                    {l.acknowledged_at && <span>Acked: {date(l.acknowledged_at)}</span>}
                    {l.error_message && <span className="text-red-600">{l.error_message}</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
