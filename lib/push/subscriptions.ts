import { createAdminClient } from '@/lib/supabase/admin';
import {
  fcmEndpointForToken,
  isValidFcmToken,
  normalize,
  type Preferences,
  type PushPlatform,
  type PushTransport,
} from './policy';

export type PushSubscriptionDb = {
  permissions?: string[];
  preferences: Preferences;
  id: string;
  user_id: string;
  role: string;
  transport: PushTransport;
  platform: PushPlatform;
  endpoint: string;
  fcm_token: string | null;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  device_label: string | null;
  app_version: string | null;
  device_model: string | null;
  os_version: string | null;
  permission_status: 'unknown' | 'granted' | 'denied' | 'prompt';
  battery_exempt: boolean | null;
  kds_always_on: boolean;
  kiosk_active: boolean;
  is_online: boolean;
  is_active: boolean;
  disabled_reason: string | null;
  created_at: string;
  updated_at: string;
  last_used_at: string | null;
  last_heartbeat_at: string | null;
  last_notification_sent_at: string | null;
  last_acknowledged_at: string | null;
};

export type DeviceTelemetry = {
  platform?: PushPlatform;
  appVersion?: string | null;
  deviceModel?: string | null;
  osVersion?: string | null;
  permissionStatus?: 'unknown' | 'granted' | 'denied' | 'prompt';
  batteryExempt?: boolean | null;
  kdsAlwaysOn?: boolean;
  kioskActive?: boolean;
  isOnline?: boolean;
};

function sanitizeShort(value: string | null | undefined, maxLen = 80): string | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Saves or updates a Web Push subscription for a user.
 */
export async function savePushSubscription(
  userId: string,
  role: string,
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  userAgent?: string | null,
  deviceLabel?: string | null,
  preferences: Partial<Preferences> = { version: 2 },
  telemetry?: DeviceTelemetry
): Promise<{ success: boolean; error?: string; id?: string }> {
  const adminClient = createAdminClient();
  const { endpoint, keys } = subscription;
  const nowIso = new Date().toISOString();

  try {
    const { data, error } = await adminClient
      .from('push_subscriptions')
      .upsert(
        {
          preferences: normalize(preferences),
          user_id: userId,
          role,
          transport: 'webpush',
          platform: telemetry?.platform || 'web',
          endpoint,
          fcm_token: null,
          p256dh: keys.p256dh,
          auth: keys.auth,
          user_agent: userAgent || null,
          device_label: sanitizeShort(deviceLabel, 40) || null,
          app_version: sanitizeShort(telemetry?.appVersion, 32),
          device_model: sanitizeShort(telemetry?.deviceModel, 80),
          os_version: sanitizeShort(telemetry?.osVersion, 40),
          permission_status: telemetry?.permissionStatus || 'granted',
          battery_exempt: telemetry?.batteryExempt ?? null,
          kds_always_on: Boolean(telemetry?.kdsAlwaysOn),
          kiosk_active: Boolean(telemetry?.kioskActive),
          is_online: telemetry?.isOnline ?? true,
          last_heartbeat_at: nowIso,
          is_active: true,
          disabled_reason: null,
          updated_at: nowIso,
        },
        { onConflict: 'endpoint' }
      )
      .select('id')
      .single();

    if (error) {
      console.error('Failed to save push subscription to DB:', error);
      return { success: false, error: 'Database update failed.' };
    }

    return { success: true, id: data.id };
  } catch (err: any) {
    console.error('savePushSubscription error:', err);
    return { success: false, error: err?.message || 'Database update failed.' };
  }
}

/**
 * Saves or refreshes a native Android FCM device registration.
 */
export async function saveFcmSubscription(options: {
  userId: string;
  role: string;
  fcmToken: string;
  previousId?: string | null;
  deviceLabel?: string | null;
  userAgent?: string | null;
  preferences?: Partial<Preferences>;
  telemetry?: DeviceTelemetry;
}): Promise<{ success: boolean; error?: string; id?: string }> {
  const { userId, role, fcmToken, previousId, deviceLabel, userAgent, preferences, telemetry } =
    options;
  if (!isValidFcmToken(fcmToken)) {
    return { success: false, error: 'Invalid FCM registration token.' };
  }

  const adminClient = createAdminClient();
  const endpoint = fcmEndpointForToken(fcmToken);
  const nowIso = new Date().toISOString();

  try {
    let mergedPrefs = normalize(preferences || {});
    if (!preferences && previousId) {
      const { data: prev } = await adminClient
        .from('push_subscriptions')
        .select('id, preferences')
        .eq('id', previousId)
        .eq('user_id', userId)
        .maybeSingle();
      if (prev?.preferences) {
        mergedPrefs = normalize(prev.preferences as Partial<Preferences>);
      }
    }

    const { data, error } = await adminClient
      .from('push_subscriptions')
      .upsert(
        {
          user_id: userId,
          role,
          transport: 'fcm',
          platform: telemetry?.platform || 'android',
          endpoint,
          fcm_token: fcmToken,
          p256dh: '',
          auth: '',
          user_agent: userAgent || null,
          device_label:
            sanitizeShort(deviceLabel, 40) ||
            sanitizeShort(telemetry?.deviceModel, 40) ||
            'Android Device',
          app_version: sanitizeShort(telemetry?.appVersion, 32),
          device_model: sanitizeShort(telemetry?.deviceModel, 80),
          os_version: sanitizeShort(telemetry?.osVersion, 40),
          permission_status: telemetry?.permissionStatus || 'granted',
          battery_exempt: telemetry?.batteryExempt ?? null,
          kds_always_on: Boolean(telemetry?.kdsAlwaysOn),
          kiosk_active: Boolean(telemetry?.kioskActive),
          is_online: telemetry?.isOnline ?? true,
          last_heartbeat_at: nowIso,
          preferences: mergedPrefs,
          is_active: true,
          disabled_reason: null,
          updated_at: nowIso,
        },
        { onConflict: 'endpoint' }
      )
      .select('id')
      .single();

    if (error || !data) {
      console.error('Failed to save FCM subscription:', error);
      return { success: false, error: 'Database update failed.' };
    }

    if (previousId && previousId !== data.id) {
      await adminClient
        .from('push_subscriptions')
        .update({
          is_active: false,
          is_online: false,
          disabled_reason: 'replaced',
          updated_at: nowIso,
        })
        .eq('id', previousId)
        .eq('user_id', userId);
    }

    return { success: true, id: data.id };
  } catch (err: any) {
    console.error('saveFcmSubscription error:', err);
    return { success: false, error: err?.message || 'Database update failed.' };
  }
}

/**
 * Updates live device health heartbeat and OS permission / KDS status.
 */
export async function recordDeviceHeartbeat(options: {
  subscriptionId: string;
  userId: string;
  telemetry: DeviceTelemetry;
}): Promise<boolean> {
  const adminClient = createAdminClient();
  const nowIso = new Date().toISOString();
  const updatePayload: Record<string, unknown> = {
    is_online: options.telemetry.isOnline ?? true,
    last_heartbeat_at: nowIso,
    updated_at: nowIso,
  };
  if (options.telemetry.permissionStatus) {
    updatePayload.permission_status = options.telemetry.permissionStatus;
  }
  if (typeof options.telemetry.batteryExempt === 'boolean') {
    updatePayload.battery_exempt = options.telemetry.batteryExempt;
  }
  if (typeof options.telemetry.kdsAlwaysOn === 'boolean') {
    updatePayload.kds_always_on = options.telemetry.kdsAlwaysOn;
  }
  if (typeof options.telemetry.kioskActive === 'boolean') {
    updatePayload.kiosk_active = options.telemetry.kioskActive;
  }
  if (options.telemetry.appVersion) {
    updatePayload.app_version = sanitizeShort(options.telemetry.appVersion, 32);
  }
  if (options.telemetry.deviceModel) {
    updatePayload.device_model = sanitizeShort(options.telemetry.deviceModel, 80);
  }
  if (options.telemetry.osVersion) {
    updatePayload.os_version = sanitizeShort(options.telemetry.osVersion, 40);
  }

  const { error } = await adminClient
    .from('push_subscriptions')
    .update(updatePayload)
    .eq('id', options.subscriptionId)
    .eq('user_id', options.userId)
    .eq('is_active', true);

  return !error;
}

/**
 * Deactivates a push subscription by its endpoint and verifies owner user_id.
 */
export async function removePushSubscription(
  endpoint: string,
  userId: string
): Promise<{ success: boolean; error?: string; id?: string }> {
  const adminClient = createAdminClient();

  try {
    const { error } = await adminClient
      .from('push_subscriptions')
      .update({
        is_active: false,
        is_online: false,
        disabled_reason: 'revoked',
        updated_at: new Date().toISOString(),
      })
      .eq('endpoint', endpoint)
      .eq('user_id', userId);

    if (error) {
      console.error('Failed to deactivate push subscription:', error);
      return { success: false, error: 'Database update failed.' };
    }

    return { success: true };
  } catch (err: any) {
    console.error('removePushSubscription error:', err);
    return { success: false, error: err?.message || 'Database update failed.' };
  }
}

/**
 * Fetches all active subscriptions where the owner user is currently active and belongs to allowed roles.
 * Joins against the profiles table to prevent authorization bypass.
 */
export async function getActiveSubscriptionsForRoles(
  allowedRoles: string[], permission?:string
): Promise<PushSubscriptionDb[]> {
  const adminClient = createAdminClient();

  try {
    const { data, error } = await adminClient
      .from('push_subscriptions')
      .select(
        `
        *,
        profiles!inner(role, is_active)
      `
      )
      .eq('is_active', true)
      .eq('profiles.is_active', true)
      .in('profiles.role',permission?['owner','manager','kitchen','waiter','driver','custom']:allowedRoles);

    if (error) {
      console.error('Failed to fetch subscriptions for roles:', error);
      throw error;
    }

    const rights=new Map<string,string[]>();
    if(permission && data?.length){
      const current=await adminClient.rpc('team_access',{p_ids:[...new Set(data.map(s=>s.user_id))]});
      if(current.error)throw current.error;
      for(const row of current.data) rights.set(row.user_id,row.permissions);
    }
    const mapped = (data || []).map((row: any) => ({
      ...row,
      transport: row.transport || (row.fcm_token ? 'fcm' : 'webpush'),
      platform: row.platform || 'web',
      role: row.profiles?.role || row.role,
      permissions:rights.get(row.user_id)??[],
    }));

    return mapped.filter(s=>!permission || s.permissions.includes(permission) ||
      (permission==='dispatch' && s.permissions.includes('drive'))) as PushSubscriptionDb[];
  } catch (err) {
    console.error('getActiveSubscriptionsForRoles error:', err);
    throw err;
  }
}

/**
 * Updates the last used & sent timestamps of a subscription.
 */
export async function updateSubscriptionLastUsed(id: string): Promise<void> {
  const adminClient = createAdminClient();
  const nowIso = new Date().toISOString();
  try {
    await adminClient
      .from('push_subscriptions')
      .update({
        last_used_at: nowIso,
        last_notification_sent_at: nowIso,
      })
      .eq('id', id);
  } catch (err) {
    console.error('Failed to update subscription last used timestamp:', err);
  }
}
