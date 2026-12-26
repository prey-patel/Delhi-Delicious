'use client';

import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useAdminOrderAlerts } from '@/hooks/use-admin-order-alerts';
import {
  ADMIN_SOUND_BROADCAST_CHANNEL,
  ADMIN_SOUND_STORAGE_KEY,
  ADMIN_SOUND_UPDATED_EVENT,
} from '@/lib/admin/alert-sound';
import { isNativeAndroidApp, syncNativeOrderAlarms } from '@/lib/native/android-bridge';
import type { ActiveAlertItem } from '@/app/api/notifications/active-alerts/route';

interface AdminAlertsContextType {
  soundEnabled: boolean;
  toggleSound: () => void;
  unlockAudio: () => void;
  pendingCount: number;
  audioState: AudioContextState;
  hasUnlockedInSession: boolean;
  soundSetting: string;
  soundSettingReady: boolean;
  isNativeAndroid: boolean;
}

const AdminAlertsContext = createContext<AdminAlertsContextType | undefined>(undefined);

export function AdminAlertsProvider({
  children,
  enabled = true,
}: {
  children: ReactNode;
  enabled?: boolean;
}) {
  const [pendingCount, setPendingCount] = useState(0);
  const [soundSetting, setSoundSetting] = useState<string>('alarm-drum-bass');
  const [soundSettingReady, setSoundSettingReady] = useState(false);
  const soundSettingRef = React.useRef(soundSetting);
  soundSettingRef.current = soundSetting;

  const {
    soundEnabled,
    toggleSound,
    unlockAudio,
    audioState,
    hasUnlockedInSession,
    isNativeAndroid,
  } = useAdminOrderAlerts(
    enabled ? pendingCount : 0,
    soundSetting,
    enabled && soundSettingReady
  );

  useEffect(() => {
    if (!enabled) {
      setPendingCount(0);
      setSoundSettingReady(false);
      return;
    }
    const supabase = createClient();

    const applySoundSetting = (nextSetting: string) => {
      if (!nextSetting) return;
      setSoundSetting(nextSetting);
      try {
        localStorage.setItem(ADMIN_SOUND_STORAGE_KEY, nextSetting);
      } catch {
        // Ignore storage errors
      }
    };

    try {
      const cached = localStorage.getItem(ADMIN_SOUND_STORAGE_KEY);
      if (cached) {
        setSoundSetting(cached);
      }
    } catch {
      // Ignore storage errors
    }

    let sequence = 0;
    const fetchPendingCount = async () => {
      try {
        const request = ++sequence;
        if (isNativeAndroidApp()) {
          const res = await fetch('/api/notifications/active-alerts?scope=admin', {
            cache: 'no-store',
          });
          if (res.ok && request === sequence) {
            const payload = (await res.json()) as {
              alerts?: ActiveAlertItem[];
              config?: {
                sound?: string;
                defaultVolume?: number;
                vibrationEnabled?: boolean;
                intervalSec?: number;
                ownerSec?: number;
                continuous?: boolean;
                managedKinds?: string[];
              };
            };
            const alerts = payload.alerts || [];
            const pendingOrders = alerts.filter((a) => a.kind === 'pending-admin');
            setPendingCount(pendingOrders.length);
            try {
              localStorage.setItem(
                'dd-android-alarm-mode',
                payload.config?.continuous === false ? 'interval' : 'continuous'
              );
            } catch {
              // Ignore storage errors
            }
            const managedKinds = payload.config?.managedKinds ?? [
              'pending-admin',
              'delivery-ready',
              'table-service',
            ];
            if (soundEnabled) {
              void syncNativeOrderAlarms(alerts, {
                sound: payload.config?.sound || soundSettingRef.current,
                volume: payload.config?.defaultVolume,
                vibrate: payload.config?.vibrationEnabled,
                continuous: payload.config?.continuous ?? true,
                repeatSec: payload.config?.intervalSec,
                escalateSec: payload.config?.ownerSec,
                pruneMissing: true,
                managedKinds,
              });
            } else {
              void syncNativeOrderAlarms([], {
                pruneMissing: true,
                managedKinds,
              });
            }
            return;
          }
        }

        const { count, error } = await supabase
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending');
        if (request === sequence && !error && count !== null) {
          setPendingCount(count);
        }
      } catch (err) {
        console.error('[Admin Alerts Context] Failed to fetch pending count:', err);
      }
    };

    const fetchSoundSetting = async () => {
      try {
        const { data, error } = await supabase
          .from('system_settings')
          .select('value')
          .eq('key', 'admin_notification_sound')
          .maybeSingle();
        if (!error && typeof data?.value === 'string' && data.value.trim().length > 0) {
          applySoundSetting(data.value);
        }
      } catch (err) {
        console.error('[Admin Alerts Context] Failed to fetch sound setting:', err);
      } finally {
        setSoundSettingReady(true);
      }
    };

    void fetchPendingCount();
    void fetchSoundSetting();
    const refresh = () => {
      if (!document.hidden && navigator.onLine) void fetchPendingCount();
    };
    const timer = setInterval(refresh, 20000);
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);

    const ordersChannel = supabase
      .channel('admin-global-orders-alert')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        void fetchPendingCount();
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void fetchPendingCount();
        }
      });

    const serviceChannel = supabase
      .channel('admin-global-service-alert')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'table_service' }, () => {
        if (isNativeAndroidApp()) void fetchPendingCount();
      })
      .subscribe();

    const settingsChannel = supabase
      .channel('admin-global-settings-alert')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'system_settings' },
        (payload) => {
          const row = payload.new as { key?: string; value?: unknown } | undefined;
          if (row?.key === 'admin_notification_sound' && typeof row.value === 'string' && row.value.trim().length > 0) {
            applySoundSetting(row.value);
            setSoundSettingReady(true);
            if (isNativeAndroidApp()) void fetchPendingCount();
          } else if (row?.key === 'android_alarm_mode') {
            if (isNativeAndroidApp()) void fetchPendingCount();
          }
        }
      )
      .subscribe();

    const handleLocalSoundUpdate = (event: Event) => {
      const next = (event as CustomEvent<string>).detail;
      if (typeof next === 'string' && next.trim().length > 0) {
        applySoundSetting(next);
        setSoundSettingReady(true);
        if (isNativeAndroidApp()) void fetchPendingCount();
      }
    };
    window.addEventListener(ADMIN_SOUND_UPDATED_EVENT, handleLocalSoundUpdate);

    let soundChannel: BroadcastChannel | null = null;
    if ('BroadcastChannel' in window) {
      soundChannel = new BroadcastChannel(ADMIN_SOUND_BROADCAST_CHANNEL);
      soundChannel.onmessage = (event: MessageEvent) => {
        if (event.data?.type === 'sound-updated' && typeof event.data.value === 'string') {
          applySoundSetting(event.data.value);
          setSoundSettingReady(true);
        }
      };
    }

    return () => {
      clearInterval(timer);
      sequence++;
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      void ordersChannel.unsubscribe();
      void serviceChannel.unsubscribe();
      void settingsChannel.unsubscribe();
      window.removeEventListener(ADMIN_SOUND_UPDATED_EVENT, handleLocalSoundUpdate);
      soundChannel?.close();
    };
  }, [enabled, soundEnabled]);

  return (
    <AdminAlertsContext.Provider
      value={{
        soundEnabled,
        toggleSound,
        unlockAudio,
        pendingCount,
        audioState,
        hasUnlockedInSession,
        soundSetting,
        soundSettingReady,
        isNativeAndroid,
      }}
    >
      {children}
    </AdminAlertsContext.Provider>
  );
}

export function useAdminAlerts() {
  const context = useContext(AdminAlertsContext);
  if (!context) {
    throw new Error('useAdminAlerts must be used within an AdminAlertsProvider');
  }
  return context;
}
