import { createAdminClient } from '@/lib/supabase/admin';
import {
  getActiveSubscriptionsForRoles,
  updateSubscriptionLastUsed,
  type PushSubscriptionDb,
} from './subscriptions';
import { sendWebPush } from './web-push';
import { sendFcmDataMessage } from './fcm';
import {
  buildAlertKey,
  eligible,
  normalize,
  type Kind,
} from './policy';

export type PushEventType =
  | 'pending-admin'
  | 'approved-kds'
  | 'table-service'
  | 'delivery-ready'
  | 'reservation';

type Message = {
  title: string;
  body: string;
  clickPath: string;
  action?: 'ALERT' | 'STOP_ALARM';
  orderNumber?: string;
  orderType?: string;
  tableNumber?: string;
  totalAmount?: string;
  dishSummary?: string;
  entityStatus?: string;
  escalated?: boolean;
  repeatSec?: number;
  escalateSec?: number;
  sound?: string;
  volume?: number;
  vibrate?: boolean;
  continuous?: boolean;
  stopKinds?: Kind[];
};

const SERVICE_KIND_LABELS: Record<string, string> = {
  waiter: 'Waiter requested / Prośba o kelnera',
  water: 'Water requested / Prośba o wodę',
  bill: 'Bill requested / Prośba o rachunek',
};

type KitchenItem = {
  quantity: number;
  item_name_en: string | null;
  item_name_pl: string | null;
};

function dishSummary(items: KitchenItem[]) {
  const lines: string[] = [];
  for (const item of items) {
    const name = (item.item_name_en?.trim() || item.item_name_pl?.trim() || 'Dish').replace(
      /\s+/g,
      ' '
    );
    const chars = Array.from(name);
    const dish = item.quantity + ' × ' + (chars.length > 70 ? chars.slice(0, 69).join('') + '…' : name);
    if ([...lines, dish].join(' · ').length > 220) break;
    lines.push(dish);
  }
  const remaining = items.length - lines.length;
  return lines.join(' · ') + (remaining ? ' · +' + remaining + ' more' : '');
}

async function resolveDefaultSoundAndConfig(): Promise<{
  sound: string;
  continuous: boolean;
  intervalSec: number;
  kdsRepeatSec: number;
  ownerSec: number;
  vibrationEnabled: boolean;
  defaultVolume: number;
}> {
  const db = createAdminClient();
  const [modeRes, runtimeRes] = await Promise.all([
    db.from('system_settings').select('value').eq('key', 'android_alarm_mode').maybeSingle(),
    db
      .from('alert_runtime')
      .select('interval_sec, kds_repeat_sec, owner_sec, vibration_enabled, default_volume')
      .eq('singleton', true)
      .maybeSingle(),
  ]);

  return {
    sound: 'high-chime',
    continuous: modeRes.data?.value !== 'interval',
    intervalSec: runtimeRes.data?.interval_sec ?? 30,
    kdsRepeatSec: runtimeRes.data?.kds_repeat_sec ?? runtimeRes.data?.interval_sec ?? 30,
    ownerSec: runtimeRes.data?.owner_sec ?? 60,
    vibrationEnabled: runtimeRes.data?.vibration_enabled ?? true,
    defaultVolume: runtimeRes.data?.default_volume ?? 95,
  };
}

export async function deliver(
  sub: PushSubscriptionDb,
  kind: Kind,
  id: string,
  slot: number,
  msg: Message,
  assignment?:string
): Promise<boolean> {
  const db = createAdminClient();
  const key = [kind, id, assignment??slot, sub.id].join(':');
  const alertKey = buildAlertKey(kind, id);
  const transport = sub.transport || (sub.fcm_token ? 'fcm' : 'webpush');
  if(msg.action==='STOP_ALARM'&&(transport!=='fcm'||!sub.fcm_token))return false
  const logs = () => db.from('push_notification_logs');
  const nowIso = new Date().toISOString();

  const entityType = kind.startsWith('reservation')
    ? 'reservation'
    : kind === 'table-service'
      ? 'table_service'
      : kind === 'test'
        ? 'device'
        : 'order';

  const { data, error } = await logs()
    .insert({
      event_key: key,
      entity_type: entityType,
      entity_id: id,
      recipient_user_id: sub.user_id,
      role_target: sub.role,
      transport,
      subscription_id: sub.id,
      status: 'queued',
      queued_at: nowIso,
      delivery_attempts: 1,
      metadata: {
        subscriptionId: sub.id,
        phase1: true,
        nativeV2: true,
        kind,
        slot,
        alertKey,
      },
    })
    .select('id')
    .single();

  let log = data;
  if (error) {
    if (error.code !== '23505') throw error;
    // Atomic retry claim. A live concurrent sender or a completed slot wins.
    const retry = await logs()
      .update({
        status: 'queued',
        queued_at: nowIso,
        created_at: nowIso,
        error_message: null,
      })
      .eq('event_key', key)
      .eq('recipient_user_id', sub.user_id)
      .or(
        'status.eq.failed,and(status.in.(pending,queued),created_at.lt.' +
          new Date(Date.now() - 20000).toISOString() +
          ')'
      )
      .select('id')
      .maybeSingle();
    if (retry.error) throw retry.error;
    log = retry.data;
    if (!log) return false;
  }
  if (!log) throw Error('Missing send record');

  const prefs = normalize(sub.preferences || {});

  try {
    if (transport === 'fcm' && sub.fcm_token) {
      const fcmRes = await sendFcmDataMessage({
        token: sub.fcm_token,
        ttlSeconds: msg.action === 'STOP_ALARM' ? 120 : 300,
        collapseKey: msg.action === 'STOP_ALARM' ? `ack_${id}` : `${kind}_${id}`,
        data: {
          logId: log.id,
          action: msg.action || 'ALERT',
          kind,
          entityId: id,
          alertKey,
          slot,
          title: msg.title,
          body: msg.body,
          clickPath: msg.clickPath,
          orderNumber: msg.orderNumber || '',
          orderType: msg.orderType || '',
          tableNumber: msg.tableNumber || '',
          totalAmount: msg.totalAmount || '',
          dishSummary: msg.dishSummary || '',
          entityStatus: msg.entityStatus || '',
          escalated: Boolean(msg.escalated),
          continuous: msg.continuous !== false,
          repeatSec: msg.repeatSec ?? prefs.repeatSec,
          escalateSec: msg.escalateSec ?? prefs.escalateSec,
          sound: 'high-chime',
          volume: prefs.overrideVolume ? prefs.volume : msg.volume ?? prefs.volume,
          vibrate: msg.vibrate !== false && prefs.vibration !== false,
          stopKinds: msg.stopKinds?.join(',') || '',
          sentAt: nowIso,
        },
      });

      if (!fcmRes.ok) {
        await logs()
          .update({
            status: 'failed',
            failed_at: new Date().toISOString(),
            error_message: fcmRes.errorMessage || fcmRes.errorCode || 'FCM delivery failed',
          })
          .eq('id', log.id);

        if (fcmRes.unregistered) {
          await db
            .from('push_subscriptions')
            .update({ is_active: false, is_online: false, disabled_reason: 'expired' })
            .eq('id', sub.id)
            .eq('endpoint', sub.endpoint);
          return false;
        }
        throw Error(fcmRes.errorMessage || 'FCM delivery failed');
      }
    } else {
      await sendWebPush(
        { endpoint: sub.endpoint, keys: { auth: sub.auth, p256dh: sub.p256dh } },
        msg.title,
        msg.body,
        {
          logId: log.id,
          clickPath: msg.clickPath,
          tag: kind + '-' + id,
          alertKey,
          vibrate: msg.vibrate !== false && prefs.vibration !== false,
          sentAt: nowIso,
        }
      );
    }
  } catch (e) {
    const code = (e as { statusCode?: number }).statusCode;
    const errMsg =
      e instanceof Error
        ? e.message
        : code
          ? 'HTTP ' + code
          : 'Push configuration or network error';

    await logs()
      .update({
        status: 'failed',
        failed_at: new Date().toISOString(),
        error_message: code ? 'HTTP ' + code : errMsg.slice(0, 240),
      })
      .eq('id', log.id);

    if (code === 404 || code === 410) {
      await db
        .from('push_subscriptions')
        .update({ is_active: false, is_online: false, disabled_reason: 'expired' })
        .eq('id', sub.id)
        .eq('endpoint', sub.endpoint);
      return false;
    }
    throw Error('Push delivery failed');
  }

  const sentIso = new Date().toISOString();
  await logs().update({ status: 'sent', sent_at: sentIso }).eq('id', log.id).eq('status','queued');
  await updateSubscriptionLastUsed(sub.id);
  return true;
}

// A reassignment during delivery is a one-off message, never a pickup alarm.
export async function notifyDriverHandoff(id:string,target:string,assignment:string){
  const db=createAdminClient()
  const subs=await getActiveSubscriptionsForRoles([],'drive')
  const {data,error}=await db.from('orders').select('id,reference_code')
    .eq('id',id).eq('assigned_driver_id',target).eq('order_type','delivery')
    .eq('status','out_for_delivery').maybeSingle()
  if(error)throw error
  if(!data)return {sent:0,failed:0}
  const recipients=subs.filter(s=>s.user_id===target&&eligible(normalize(s.preferences||{}),'delivery-ready',0))
  const results=await Promise.allSettled(recipients.map(sub=>deliver(sub,'delivery-ready',id,0,{
    title:'Delivery assigned / Przydzielono dostawę',
    body:'Open dispatch to review the active delivery. / Sprawdź aktywną dostawę.',
    orderNumber:data.reference_code,clickPath:'/admin/delivery',entityStatus:'out_for_delivery',
    continuous:false
  },assignment)))
  const sent=results.filter(r=>r.status==='fulfilled'&&r.value).length
  return {sent,failed:results.length-sent}
}

export async function dispatchEvent(
  id: string,
  kind: Kind,
  slot = 0,
  ownerSecOverride?: number
): Promise<{ done: boolean; count: number; failed: boolean }> {
  const db = createAdminClient();
  const cfg = await resolveDefaultSoundAndConfig();
  const ownerSec = ownerSecOverride ?? cfg.ownerSec;

  if (kind === 'test') {
    const subs = await getActiveSubscriptionsForRoles(['owner','manager','kitchen','waiter','driver','custom']);
    const sub = subs.find((s) => s.id === id);
    const sent =
      sub &&
      (await deliver(sub, kind, id, slot, {
        title: 'Delhi Delicious · Test Alert',
        body: 'High-priority order alert & alarm channel test.',
        clickPath: sub.role === 'kitchen' ? '/admin/kds' : '/admin/settings#notifications',
        orderNumber: 'TEST-01',
        orderType: 'delivery',
        sound: cfg.sound,
        volume: cfg.defaultVolume, vibrate: cfg.vibrationEnabled,
        continuous: cfg.continuous,
        repeatSec: cfg.intervalSec,
        escalateSec: ownerSec,
      }));
    return { done: true, count: sent ? 1 : 0, failed: false };
  }

  if (kind === 'order-acknowledged') {
    const subs = await getActiveSubscriptionsForRoles(['owner','manager','kitchen','waiter','driver','custom']);
    const fcmSubs = subs.filter((s) => (s.transport === 'fcm' || Boolean(s.fcm_token)));
    if (fcmSubs.length === 0) {
      return { done: true, count: 0, failed: false };
    }
    const { data: orderRow, error: stateError } = await db
      .from('orders')
      .select('id, status')
      .eq('id', id)
      .maybeSingle();

    if(stateError) throw stateError;
    const stopKinds: Kind[] = [];
    if (!orderRow) {
      stopKinds.push('table-service', 'reservation');
    } else {
      // A stop also suppresses delayed FCM copies. Never suppress a future stage.
      if (['approved','preparing','ready_for_pickup','out_for_delivery','completed','cancelled','rejected'].includes(orderRow.status)) stopKinds.push('pending-admin');
      if (['preparing','ready_for_pickup','out_for_delivery','completed','cancelled','rejected'].includes(orderRow.status)) stopKinds.push('approved-kds');
      if (['out_for_delivery','completed','cancelled','rejected'].includes(orderRow.status)) stopKinds.push('delivery-ready');
    }
    if (stopKinds.length === 0) {
      return { done: true, count: 0, failed: false };
    }
    const stopSlot = Math.floor(Date.now() / 1000);
    const results = await Promise.allSettled(
      fcmSubs.map((s) =>
        deliver(s, 'order-acknowledged', id, stopSlot, {
          action: 'STOP_ALARM',
          title: 'Order Acknowledged',
          body: 'Alarm cleared across devices',
          clickPath: '/admin/orders',
          entityStatus: orderRow?.status || 'acknowledged',
          stopKinds,
        })
      )
    );
    return {
      done: true,
      count: results.filter((r) => r.status === 'fulfilled' && r.value).length,
      failed: results.some((r) => r.status === 'rejected'),
    };
  }

  if (kind === 'table-service') {
    const subs = await getActiveSubscriptionsForRoles([], 'tables');
    const { data: row, error } = await db
      .from('table_service')
      .select('id, kind, state, table_sessions!inner(dining_tables!inner(table_number))')
      .eq('id', id)
      .maybeSingle();

    if (error) throw error;
    if (!row || row.state !== 'waiting') {
      return { done: true, count: 0, failed: false };
    }

    const sessionRef = row.table_sessions as unknown as {
      dining_tables?: { table_number?: number };
    };
    const tableNum = sessionRef?.dining_tables?.table_number;
    const tableLabel = tableNum != null ? `Table ${tableNum}` : 'Table';
    const reqLabel = SERVICE_KIND_LABELS[row.kind] || 'Table assistance requested';

    const results = await Promise.allSettled(
      subs
        .filter((s) => eligible(normalize(s.preferences || {}), 'table-service', slot, ownerSec))
        .map((s) =>
          deliver(s, 'table-service', id, slot, {
            title: `Delhi Delicious · ${tableLabel}`,
            body: reqLabel,
            clickPath: '/admin/tables',
            orderNumber: tableLabel,
            orderType: 'dine_in',
            tableNumber: tableNum != null ? String(tableNum) : '',
            entityStatus: row.state,
            escalated: slot >= ownerSec,
            continuous: cfg.continuous,
            repeatSec: cfg.intervalSec,
            escalateSec: ownerSec,
            sound: cfg.sound,
            volume: cfg.defaultVolume, vibrate: cfg.vibrationEnabled,
          })
        )
    );

    return {
      done: false,
      count: results.filter((r) => r.status === 'fulfilled' && r.value).length,
      failed: results.some((r) => r.status === 'rejected'),
    };
  }

  const kitchen = kind === 'approved-kds';
  const deliveryReady = kind === 'delivery-ready';
  const reservation = kind.startsWith('reservation');
  const cancelled = kind.endsWith('-cancelled');

  const capability=kitchen?'kitchen':deliveryReady?'dispatch':reservation?'reservations':'orders';
  const subs = await getActiveSubscriptionsForRoles([],capability);

  const { data: row, error } = reservation
    ? await db.from('reservations').select('id, reference_code, status, guests_count').eq('id', id).maybeSingle()
    : kitchen || deliveryReady
      ? await db
          .from('orders')
          .select(
            'id, assigned_driver_id, reference_code, status, order_type, total_amount, dining_tables(table_number), order_items(quantity, item_name_en, item_name_pl)'
          )
          .eq('id', id)
          .maybeSingle()
      : await db
          .from('orders')
          .select(
            'id, assigned_driver_id, reference_code, status, order_type, total_amount, dining_tables(table_number), order_items(quantity, item_name_en, item_name_pl)'
          )
          .eq('id', id)
          .maybeSingle();

  if (error) throw error;

  const expectedStatus = kitchen
    ? 'approved'
    : deliveryReady
      ? 'ready_for_pickup'
      : cancelled
        ? 'cancelled'
        : 'pending';

  if (!row || row.status !== expectedStatus) {
    return { done: true, count: 0, failed: false };
  }
  if (deliveryReady && 'order_type' in row && row.order_type !== 'delivery') {
    return { done: true, count: 0, failed: false };
  }

  const order = 'order_type' in row && 'total_amount' in row
    ? row
    : { order_type: '', total_amount: 0 };
  const ref = '#' + row.reference_code;
  const orderItems =
    'order_items' in row && Array.isArray(row.order_items) ? (row.order_items as KitchenItem[]) : [];
  const summary = orderItems.length > 0 ? dishSummary(orderItems) : '';

  const dining = 'dining_tables' in row ? row.dining_tables : null;
  const tableNumberRaw =
    dining && typeof dining === 'object' && 'table_number' in dining
      ? (dining as { table_number?: number | null }).table_number
      : null;

  if (kitchen && order.order_type === 'dine_in' && orderItems.length === 0) {
    return { done: true, count: 0, failed: true };
  }

  const typeLabel =
    order.order_type === 'delivery'
      ? 'Delivery'
      : order.order_type === 'takeaway'
        ? 'Takeaway'
        : 'Dine-in';

  const clickPath = reservation
    ? '/admin/reservations'
    : kitchen
      ? '/admin/kds'
      : deliveryReady
        ? '/admin/delivery'
        : '/admin/orders/' + id;

  const defaultBody = reservation
    ? `Guests: ${'guests_count' in row ? row.guests_count : ''} · Open reservations`
    : kitchen
      ? summary || 'Ready for preparation'
      : deliveryReady
        ? `${summary ? summary + ' · ' : ''}Ready for driver pickup`
        : [
            typeLabel,
            tableNumberRaw != null ? `Table ${tableNumberRaw}` : null,
            Number(order.total_amount).toFixed(2) + ' PLN',
            summary || (cancelled ? 'Cancelled' : 'Awaiting confirmation'),
          ]
            .filter(Boolean)
            .join(' · ');

  let customTitle: string | undefined;
  if (kitchen && order.order_type === 'dine_in') {
    customTitle = (tableNumberRaw == null ? 'Dine-in' : 'Table ' + tableNumberRaw) + ' · Kitchen order ' + ref;
  }

  const results = await Promise.allSettled(
    subs
      .filter(s=>!deliveryReady || s.permissions?.includes('dispatch') ||
        ('assigned_driver_id' in row && row.assigned_driver_id===s.user_id))
      .filter((s) => eligible(normalize(s.preferences || {}), kind, slot, ownerSec))
      .map((s) => {
        const isEscalated = slot >= ownerSec;
        const label = cancelled
          ? reservation
            ? 'Reservation cancelled'
            : 'Order cancelled'
          : reservation
            ? 'New reservation'
            : kitchen
              ? slot > 0
                ? 'Kitchen order waiting'
                : 'Kitchen order'
              : deliveryReady
                ? 'Delivery ready for pickup'
                : isEscalated && s.role === 'owner'
                  ? 'Owner attention needed'
                  : slot >= 60
                    ? 'Urgent order'
                    : slot > 0
                      ? 'Order reminder'
                      : 'New order';

        return deliver(s, kind, id, slot, {
          title: customTitle ?? 'Delhi Delicious · ' + label + ' ' + ref,
          body: defaultBody,
          clickPath,
          orderNumber: row.reference_code,
          orderType: order.order_type || (reservation ? 'reservation' : ''),
          tableNumber: tableNumberRaw != null ? String(tableNumberRaw) : '',
          totalAmount: Number(order.total_amount || 0).toFixed(2),
          dishSummary: summary,
          entityStatus: row.status,
          escalated: isEscalated,
          continuous: cfg.continuous,
          repeatSec: kitchen ? cfg.kdsRepeatSec : cfg.intervalSec,
          escalateSec: ownerSec,
          sound: cfg.sound,
          volume: cfg.defaultVolume, vibrate: cfg.vibrationEnabled,
        });
      })
  );

  const shouldRepeat =
    kind === 'pending-admin' || kind === 'approved-kds' || kind === 'delivery-ready';

  return {
    done: !shouldRepeat,
    count: results.filter((r) => r.status === 'fulfilled' && r.value).length,
    failed: results.some((r) => r.status === 'rejected'),
  };
}

export async function dispatchOrderPush(orderId: string, eventType: PushEventType) {
  try {
    const result = await dispatchEvent(orderId, eventType);
    return { success: !result.failed, dispatchedCount: result.count };
  } catch {
    console.error('Order push unavailable');
    return { success: false, dispatchedCount: 0 };
  }
}

export async function dispatchOrderAcknowledged(
  entityId: string,
  stopKinds?: Kind[],
  acknowledgedByUserId?: string
): Promise<{ success: boolean; dispatchedCount: number }> {
  try {
    const db = createAdminClient();
    const nowIso = new Date().toISOString();

    // Update log lifecycle for previously sent notifications on this entity
    const ackUpdate: Record<string, unknown> = {
      status: 'acknowledged',
      acknowledged_at: nowIso,
    };
    if (acknowledgedByUserId) {
      ackUpdate.acknowledged_by = acknowledgedByUserId;
    }

    await db
      .from('push_notification_logs')
      .update(ackUpdate)
      .eq('entity_id', entityId)
      .in('metadata->>kind',stopKinds?.length ? stopKinds : ['pending-admin','approved-kds','delivery-ready','table-service'])
      .in('status', ['queued', 'sent', 'received', 'displayed']);

    const subs = await getActiveSubscriptionsForRoles(['owner','manager','kitchen','waiter','driver','custom']);
    const fcmSubs = subs.filter((s) => s.transport === 'fcm' || Boolean(s.fcm_token));
    if (fcmSubs.length === 0) {
      return { success: true, dispatchedCount: 0 };
    }

    const kindsToStop: Kind[] =
      stopKinds && stopKinds.length > 0
        ? stopKinds
        : ['pending-admin', 'approved-kds', 'delivery-ready', 'table-service'];

    const stopSlot = Math.floor(Date.now() / 1000);
    const results = await Promise.allSettled(
      fcmSubs.map((s) =>
        deliver(s, 'order-acknowledged', entityId, stopSlot, {
          action: 'STOP_ALARM',
          title: 'Order Acknowledged',
          body: 'Alarm cleared',
          clickPath: '/admin/orders',
          entityStatus: 'acknowledged',
          stopKinds: kindsToStop,
        })
      )
    );

    if (acknowledgedByUserId) {
      await db
        .from('push_subscriptions')
        .update({ last_acknowledged_at: nowIso })
        .eq('user_id', acknowledgedByUserId)
        .eq('is_active', true);
    }

    return {
      success: !results.some((r) => r.status === 'rejected'),
      dispatchedCount: results.filter((r) => r.status === 'fulfilled' && r.value).length,
    };
  } catch (err) {
    console.error('dispatchOrderAcknowledged failed:', err);
    return { success: false, dispatchedCount: 0 };
  }
}
