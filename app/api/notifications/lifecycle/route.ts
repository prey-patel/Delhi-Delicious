import { NextResponse } from 'next/server';
import { z } from 'zod';
import { validateUserAccess } from '@/lib/auth/guards';
import { createAdminClient } from '@/lib/supabase/admin';
import { recordDeviceHeartbeat } from '@/lib/push/subscriptions';
import { dispatchOrderAcknowledged } from '@/lib/push/dispatch-order-push';
import type { Kind } from '@/lib/push/policy';

const LifecycleSchema = z.discriminatedUnion('event', [
  z.object({
    event: z.enum(['received', 'displayed', 'acknowledged', 'failed']),
    logId: z.string().uuid().optional(),
    entityId: z.string().uuid().optional(),
    kind: z
      .enum([
        'pending-admin',
        'approved-kds',
        'reservation',
        'order-cancelled',
        'reservation-cancelled',
        'table-service',
        'delivery-ready',
        'order-acknowledged',
        'test',
      ])
      .optional(),
    subscriptionId: z.string().uuid().optional(),
    errorMessage: z.string().max(300).optional(),
    broadcastAck: z.boolean().optional(),
  }),
  z.object({
    event: z.literal('heartbeat'),
    subscriptionId: z.string().uuid(),
    platform: z.enum(['web', 'android', 'ios']).optional(),
    appVersion: z.string().max(32).optional(),
    deviceModel: z.string().max(80).optional(),
    osVersion: z.string().max(40).optional(),
    permissionStatus: z.enum(['unknown', 'granted', 'denied', 'prompt']).optional(),
    batteryExempt: z.boolean().nullable().optional(),
    kdsAlwaysOn: z.boolean().optional(),
    kioskActive: z.boolean().optional(),
    isOnline: z.boolean().optional(),
  }),
]);

export async function POST(request: Request) {
  let user: { userId: string; role: string };
  try {
    user = await validateUserAccess();
  } catch {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const rawBody = await request.json().catch(() => null);
  const parsed = LifecycleSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: 'Invalid payload' }, { status: 400 });
  }

  const db = createAdminClient();
  const payload = parsed.data;
  const nowIso = new Date().toISOString();

  if (payload.event === 'heartbeat') {
    const updated = await recordDeviceHeartbeat({
      subscriptionId: payload.subscriptionId,
      userId: user.userId,
      telemetry: {
        platform: payload.platform,
        appVersion: payload.appVersion,
        deviceModel: payload.deviceModel,
        osVersion: payload.osVersion,
        permissionStatus: payload.permissionStatus,
        batteryExempt: payload.batteryExempt,
        kdsAlwaysOn: payload.kdsAlwaysOn,
        kioskActive: payload.kioskActive,
        isOnline: payload.isOnline ?? true,
      },
    });
    return NextResponse.json({ ok: updated, serverTime: nowIso });
  }

  if (payload.logId) {
    if (payload.event === 'received') {
      await db
        .from('push_notification_logs')
        .update({
          status: 'received',
          received_at: nowIso,
        })
        .eq('id', payload.logId)
        .eq('recipient_user_id', user.userId)
        .in('status', ['queued', 'pending', 'sent']);
    } else if (payload.event === 'displayed') {
      await db
        .from('push_notification_logs')
        .update({
          status: 'displayed',
          displayed_at: nowIso,
        })
        .eq('id', payload.logId)
        .eq('recipient_user_id', user.userId)
        .in('status', ['queued', 'pending', 'sent', 'received']);
    } else if (payload.event === 'acknowledged') {
      await db
        .from('push_notification_logs')
        .update({
          status: 'acknowledged',
          acknowledged_at: nowIso,
          acknowledged_by: user.userId,
        })
        .eq('id', payload.logId)
        .in('status', ['queued', 'pending', 'sent', 'received', 'displayed']);
    } else if (payload.event === 'failed') {
      await db
        .from('push_notification_logs')
        .update({
          status: 'failed',
          failed_at: nowIso,
          error_message: payload.errorMessage || 'Device notification display failed',
        })
        .eq('id', payload.logId)
        .eq('recipient_user_id', user.userId);
    }
  }

  if (payload.event === 'acknowledged') {
    if (payload.subscriptionId) {
      await db
        .from('push_subscriptions')
        .update({ last_acknowledged_at: nowIso })
        .eq('id', payload.subscriptionId)
        .eq('user_id', user.userId);
    }
    if (payload.entityId && payload.broadcastAck !== false) {
      await dispatchOrderAcknowledged(
        payload.entityId,
        payload.kind ? [payload.kind as Kind] : undefined,
        user.userId
      );
    }
  }

  return NextResponse.json({ ok: true, serverTime: nowIso });
}
