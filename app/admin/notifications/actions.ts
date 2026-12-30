'use server';

import { createAdminClient } from '@/lib/supabase/admin';
import {
  savePushSubscription,
  saveFcmSubscription,
  removePushSubscription,
  recordDeviceHeartbeat,
  type DeviceTelemetry,
} from '@/lib/push/subscriptions';
import { headers } from 'next/headers';
import { validateUserAccess } from '@/lib/auth/guards';
import {
  allowedEndpoint,
  isValidFcmToken,
  normalize,
  type Kind,
  type Preferences,
} from '@/lib/push/policy';
import { isFcmConfigured } from '@/lib/push/fcm';
import { dispatchEvent } from '@/lib/push/dispatch-order-push';

async function access() {
  const user = await validateUserAccess();
  return { ...user, db: createAdminClient() };
}

const configured = () =>
  Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

export async function deviceState(endpoint: string, previous: string | null) {
  const { db, userId } = await access();
  if (!configured()) return 'configuration';
  if (!endpoint && !previous) return 'off';
  const devices = db
    .from('push_subscriptions')
    .select('is_active,disabled_reason,endpoint,preferences')
    .eq('user_id', userId);
  const { data, error } = await (previous
    ? devices.eq('id', previous)
    : devices.eq('endpoint', endpoint)
  ).maybeSingle();
  if (error) throw error;
  if (!data || (!data.is_active && data.disabled_reason !== 'expired')) return 'off';
  if (!data.is_active || data.endpoint !== endpoint || !data.preferences?.version) {
    return previous ? 'repair' : 'off';
  }
  return 'ready';
}

export async function subscribeToPushAction(
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  previous: string | null,
  repair: boolean,
  telemetry?: DeviceTelemetry
) {
  const { db, userId, role, permissions } = await access();
  if (
    !configured() ||
    !allowedEndpoint(subscription.endpoint) ||
    !/^[\w-]{87}$/.test(subscription.keys.p256dh) ||
    !/^[\w-]{22}$/.test(subscription.keys.auth)
  ) {
    throw Error('Invalid subscription');
  }
  const ua = (await headers()).get('user-agent') || '';
  const label = ua.match(/iPhone|iPad|Android|Windows|Macintosh|Linux/i)?.[0] || 'Browser';
  const { data: old, error } = await db
    .from('push_subscriptions')
    .select('id,preferences,is_active,disabled_reason,endpoint')
    .eq('user_id', userId)
    .eq(previous ? 'id' : 'endpoint', previous || subscription.endpoint)
    .maybeSingle();
  if (error || (repair && (!old || (!old.is_active && old.disabled_reason !== 'expired')))) {
    throw Error('Registration unavailable');
  }
  const saved = await savePushSubscription(
    userId,
    role,
    subscription,
    ua,
    label,
    normalize(old?.preferences || {}),
    telemetry
  );
  if (!saved.id) throw Error('Registration failed');
  if (old && old.id !== saved.id) await removePushSubscription(old.endpoint, userId);
  return saved.id;
}

export async function registerFcmDeviceAction(options: {
  fcmToken: string;
  previousId?: string | null;
  deviceLabel?: string | null;
  telemetry?: DeviceTelemetry;
}) {
  const { userId, role } = await validateUserAccess();
  if (!isValidFcmToken(options.fcmToken)) {
    throw Error('Invalid FCM token');
  }
  const ua = (await headers()).get('user-agent') || '';
  const saved = await saveFcmSubscription({
    userId,
    role,
    fcmToken: options.fcmToken,
    previousId: options.previousId,
    deviceLabel: options.deviceLabel,
    userAgent: ua,
    telemetry: {
      ...options.telemetry,
      platform: 'android',
      isOnline: true,
    },
  });
  if (!saved.success || !saved.id) {
    throw Error(saved.error || 'Failed to register Android device');
  }
  return {
    id: saved.id,
    fcmConfigured: isFcmConfigured(),
  };
}

export async function sendDeviceHeartbeatAction(
  subscriptionId: string,
  telemetry: DeviceTelemetry
) {
  const { userId } = await access();
  return recordDeviceHeartbeat({ subscriptionId, userId, telemetry });
}

export async function unsubscribeFromPushAction(endpoint: string) {
  const { userId } = await validateUserAccess();
  return removePushSubscription(endpoint, userId);
}

export async function acknowledgeAlertAction(entityId: string, kind?: Kind) {
  const { userId } = await access();
  return {success:true, dispatchedCount:0}; // Compatibility for older clients.
}

export async function getAlertPanel() {
  const { db, userId, role, permissions } = await access();
  let devices = db
    .from('push_subscriptions')
    .select(
      'id,user_id,device_label,role,transport,platform,app_version,device_model,os_version,permission_status,battery_exempt,kds_always_on,kiosk_active,is_online,is_active,disabled_reason,last_used_at,last_heartbeat_at,last_notification_sent_at,last_acknowledged_at,preferences,created_at'
    )
    .order('created_at', { ascending: false });

  let logs = db
    .from('push_notification_logs')
    .select(
      'id,status,transport,subscription_id,entity_id,error_message,created_at,queued_at,sent_at,received_at,displayed_at,acknowledged_at,failed_at,delivery_attempts,metadata,role_target'
    )
    .order('created_at', { ascending: false })
    .limit(25);

  if (!permissions.includes('settings')) {
    devices = devices.eq('user_id', userId);
    logs = logs.eq('recipient_user_id', userId);
  }

  const jobsQuery =
    permissions.includes('settings')
      ? db
          .from('alert_jobs')
          .select('id,entity_id,kind,started_at,due_at,attempt')
          .order('due_at', { ascending: true })
          .limit(20)
      : Promise.resolve({ data: [], error: null });

  const [d, l, c, modeRes, j] = await Promise.all([
    devices,
    logs,
    db
      .from('alert_runtime')
      .select(
        'interval_sec,kds_repeat_sec,owner_sec,vibration_enabled,default_volume,last_run,kiosk_pin_hash,kiosk_pin_updated_at'
      )
      .single(),
    db.from('system_settings').select('value').eq('key', 'android_alarm_mode').maybeSingle(),
    jobsQuery,
  ]);

  if (d.error || l.error || c.error) throw Error('Alert setup incomplete');

  // Never expose PIN hash/salt to client
  const { kiosk_pin_hash, ...safeConfig } = c.data;
  return {
    devices: d.data,
    logs: l.data,
    pendingJobs: j.data || [],
    config: {
      ...safeConfig,
      androidAlarmMode: modeRes.data?.value === 'interval' ? ('interval' as const) : ('continuous' as const),
      hasKioskPin: Boolean(kiosk_pin_hash),
    },
    owner: role === 'owner',
    manager: permissions.includes('settings'),
    userId,
    fcmConfigured: isFcmConfigured(),
    webPushConfigured: configured(),
  };
}

export async function updateDevice(id: string, p: Preferences | null, label = '') {
  const { db, userId, role, permissions } = await access();
  let q = db
    .from('push_subscriptions')
    .update(
      p
        ? {
            preferences: normalize(p),
            device_label: label.trim().slice(0, 40) || 'Browser',
          }
        : { is_active: false, is_online: false, disabled_reason: 'revoked' }
    )
    .eq('id', id);
  if ((!permissions.includes('settings')) || p) q = q.eq('user_id', userId);
  const { error } = await q.select('id').single();
  if (error) throw error;
}

export async function setSchedule(
  interval: number,
  owner: number,
  options?: {
    kdsRepeatSec?: number;
    vibrationEnabled?: boolean;
    defaultVolume?: number;
    androidAlarmMode?: 'continuous' | 'interval';
  }
) {
  const { db, userId, role, permissions } = await access();
  if (!permissions.includes('settings')) throw Error('Unauthorized');

  const payload: Record<string, unknown> = {
    interval_sec: interval,
    owner_sec: owner,
  };
  if (typeof options?.kdsRepeatSec === 'number') {
    payload.kds_repeat_sec = options.kdsRepeatSec;
  }
  if (typeof options?.vibrationEnabled === 'boolean') {
    payload.vibration_enabled = options.vibrationEnabled;
  }
  if (typeof options?.defaultVolume === 'number') {
    payload.default_volume = Math.min(100, Math.max(10, Math.round(options.defaultVolume)));
  }

  const { error } = await db.from('alert_runtime').update(payload).eq('singleton', true);
  if (error) throw error;

  if (options?.androidAlarmMode === 'continuous' || options?.androidAlarmMode === 'interval') {
    const { error: modeErr } = await db.from('system_settings').upsert({
      key: 'android_alarm_mode',
      value: options.androidAlarmMode,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    });
    if (modeErr) throw modeErr;
  }
}

export async function testDevice(id: string, immediate = false) {
  const { db, userId, role, permissions } = await access();
  let q = db.from('push_subscriptions').select('id').eq('id', id).eq('is_active', true);
  if (!permissions.includes('settings')) {
    q = q.eq('user_id', userId);
  }
  const { data } = await q.single();
  if (!data) throw Error('Inactive device');

  if (immediate) {
    const result = await dispatchEvent(id, 'test', Date.now());
    if (result.failed || result.count === 0) {
      throw Error('Immediate test push could not be delivered');
    }
    return;
  }

  const { error } = await db
    .from('alert_jobs')
    .upsert(
      { kind: 'test', entity_id: id, due_at: new Date(Date.now() + 6000).toISOString(), started_at: new Date().toISOString(), attempt: 0 },
      { onConflict: 'entity_id,kind' }
    );
  if (error) throw error;
}
