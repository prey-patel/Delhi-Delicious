import {measure} from '@/lib/orders/telemetry';
import {fullQueue} from '@/lib/push/snapshot'
import { NextResponse } from 'next/server';
import { validateUserAccess } from '@/lib/auth/guards';
import { createAdminClient } from '@/lib/supabase/admin';
import {eligible,normalize,type Kind} from '@/lib/push/policy';

export type ActiveAlertItem = {
  alertKey: string;
  kind: Kind;
  entityId: string;
  referenceCode: string;
  orderType: string;
  tableNumber: string;
  status: string;
  title: string;
  body: string;
  clickPath: string;
  createdAt: string;
  escalated: boolean;
};

function summarizeDishes(
  items: Array<{ quantity?: number; item_name_en?: string | null; item_name_pl?: string | null }> | null | undefined
): string {
  if (!Array.isArray(items) || items.length === 0) return '';
  const parts: string[] = [];
  for (const it of items) {
    const name = (it.item_name_en || it.item_name_pl || 'Dish').trim();
    const label = `${it.quantity ?? 1} × ${name}`;
    if ([...parts, label].join(' · ').length > 200) break;
    parts.push(label);
  }
  const rest = items.length - parts.length;
  return parts.join(' · ') + (rest > 0 ? ` · +${rest} more` : '');
}

/**
 * Authoritative active-alerts endpoint used for:
 * 1. Native Android fallback alarm verification & missed-order recovery when FCM is delayed.
 * 2. Verifying before sounding an alarm that an order/request has not already been processed.
 */
export async function GET(request:Request){
  return measure('alerts',()=>snapshot(request),response=>response.status>=500);
}
async function snapshot(request: Request) {
  let user: Awaited<ReturnType<typeof validateUserAccess>>;
  try {
    user = await validateUserAccess();
  } catch {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const url = new URL(request.url);
  const scopeParam = url.searchParams.get('scope') || '';
  const db = createAdminClient();
  const nowMs = Date.now();

  const device=request.headers.get('cookie')?.match(/(?:^|;\s*)dd_alert_device=([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})(?:;|$)/i)?.[1];
  const [runtimeRes, modeRes, deviceRes] = await Promise.all([
    db
      .from('alert_runtime')
      .select('interval_sec, kds_repeat_sec, owner_sec, vibration_enabled, default_volume')
      .eq('singleton', true)
      .maybeSingle(),
    db.from('system_settings').select('value').eq('key', 'android_alarm_mode').maybeSingle(),
    device ? db.from('push_subscriptions').select('preferences,is_active').eq('id',device).eq('user_id',user.userId).maybeSingle() : null,
  ]);

  if(deviceRes?.error || runtimeRes.error || modeRes.error || !runtimeRes.data)
    return NextResponse.json({ok:false,complete:false},{status:503})
  const prefs=normalize(deviceRes?.data?.preferences ?? {});
  const has=(p:typeof user.permissions[number])=>user.permissions.includes(p);
  const wantsAdmin=has('orders') && scopeParam!=='kds';
  const wantsKds=has('kitchen') && (user.role==='kitchen'||scopeParam==='kds'||!scopeParam);
  const delivery=(has('drive')||has('dispatch')) && scopeParam!=='kds';
  const tables=has('tables') && scopeParam!=='kds';
  const wantsService=delivery||tables;
  const managedKinds: Kind[] = [
    ...(wantsAdmin ? (['pending-admin'] as Kind[]) : []),
    ...(wantsKds ? (['approved-kds'] as Kind[]) : []),
    ...(delivery ? (['delivery-ready'] as Kind[]) : []),
    ...(tables ? (['table-service'] as Kind[]) : []),
  ];

  const config = {
    intervalSec: runtimeRes.data?.interval_sec ?? 30,
    kdsRepeatSec: runtimeRes.data?.kds_repeat_sec ?? runtimeRes.data?.interval_sec ?? 30,
    ownerSec: runtimeRes.data?.owner_sec ?? 60,
    vibrationEnabled: runtimeRes.data?.vibration_enabled ?? true,
    defaultVolume: runtimeRes.data?.default_volume ?? 95,
    continuous: modeRes.data?.value !== 'interval',
    repeatSec: user.role==='kitchen'||scopeParam==='kds' ? runtimeRes.data.kds_repeat_sec ?? runtimeRes.data.interval_sec : runtimeRes.data.interval_sec,
    escalateSec: runtimeRes.data.owner_sec,
    volume: prefs.overrideVolume ? prefs.volume : runtimeRes.data.default_volume,
    vibrate: prefs.vibration && runtimeRes.data.vibration_enabled,
    pruneMissing:true, complete:true, managedKinds,
    sound: 'high-chime',
  };

  const alerts: ActiveAlertItem[] = [];

  const queries: Promise<void>[] = [];

  if (wantsAdmin) {
    queries.push(
      (async () => {
        const data = await fullQueue((from,to)=>db
          .from('orders')
          .select(
            'id, reference_code, order_type, status, total_amount, created_at, dining_tables(table_number), order_items(quantity, item_name_en, item_name_pl)',{count:'exact'}
          )
          .eq('status', 'pending')
          .order('created_at', { ascending: true })
          .order('id').range(from,to));

        for (const row of data || []) {
          const tableRel = Array.isArray(row.dining_tables)
            ? row.dining_tables[0]
            : row.dining_tables;
          const tableNumber =
            tableRel && typeof tableRel.table_number === 'number'
              ? String(tableRel.table_number)
              : '';
          const ageSec = Math.max(0, (nowMs - Date.parse(row.created_at)) / 1000);
          const summary = summarizeDishes(row.order_items);
          alerts.push({
            alertKey: `pending-admin:${row.id}`,
            kind: 'pending-admin',
            entityId: row.id,
            referenceCode: row.reference_code,
            orderType: row.order_type,
            tableNumber,
            status: row.status,
            title: `Delhi Delicious · New order #${row.reference_code}`,
            body: [
              row.order_type === 'delivery'
                ? 'Delivery'
                : row.order_type === 'takeaway'
                  ? 'Takeaway'
                  : 'Dine-in',
              tableNumber ? `Table ${tableNumber}` : null,
              `${Number(row.total_amount || 0).toFixed(2)} PLN`,
              summary || 'Awaiting confirmation',
            ]
              .filter(Boolean)
              .join(' · '),
            clickPath: `/admin/orders/${row.id}`,
            createdAt: row.created_at,
            escalated: ageSec >= config.ownerSec,
          });
        }
      })()
    );
  }

  if (wantsKds) {
    queries.push(
      (async () => {
        const data = await fullQueue((from,to)=>db
          .from('orders')
          .select(
            'id, reference_code, order_type, status, created_at, approved_at, dining_tables(table_number), order_items(quantity, item_name_en, item_name_pl)',{count:'exact'}
          )
          .eq('status', 'approved')
          .order('approved_at', { ascending: true, nullsFirst: false })
          .order('id').range(from,to));

        for (const row of data || []) {
          const tableRel = Array.isArray(row.dining_tables)
            ? row.dining_tables[0]
            : row.dining_tables;
          const tableNumber =
            tableRel && typeof tableRel.table_number === 'number'
              ? String(tableRel.table_number)
              : '';
          const since = row.approved_at || row.created_at;
          const ageSec = Math.max(0, (nowMs - Date.parse(since)) / 1000);
          const summary = summarizeDishes(row.order_items);
          alerts.push({
            alertKey: `approved-kds:${row.id}`,
            kind: 'approved-kds',
            entityId: row.id,
            referenceCode: row.reference_code,
            orderType: row.order_type,
            tableNumber,
            status: row.status,
            title:
              row.order_type === 'dine_in'
                ? `${tableNumber ? `Table ${tableNumber}` : 'Dine-in'} · Kitchen order #${row.reference_code}`
                : `Delhi Delicious · Kitchen order #${row.reference_code}`,
            body: summary || 'Ready for preparation',
            clickPath: '/admin/kds',
            createdAt: since,
            escalated: ageSec >= config.ownerSec,
          });
        }
      })()
    );
  }

  if (wantsService) {
    queries.push(
      (async () => {
        const [deliveryRes, serviceRes] = await Promise.all([
          delivery ? fullQueue((from,to)=>db
            .from('orders')
            .select('id, reference_code, order_type, status, ready_at, created_at',{count:'exact'})
            .eq('order_type', 'delivery')
            .eq('status', 'ready_for_pickup').match(has('dispatch')?{}:{assigned_driver_id:user.userId})
            .order('id').range(from,to)) : [],
          tables ? fullQueue((from,to)=>db
            .from('table_service')
            .select('id, kind, state, created_at, table_sessions!inner(dining_tables!inner(table_number))',{count:'exact'})
            .eq('state', 'waiting')
            .neq('kind', 'feedback')
            .order('id').range(from,to)) : [],
        ]);

        for (const row of deliveryRes || []) {
          const since = row.ready_at || row.created_at;
          alerts.push({
            alertKey: `delivery-ready:${row.id}`,
            kind: 'delivery-ready',
            entityId: row.id,
            referenceCode: row.reference_code,
            orderType: 'delivery',
            tableNumber: '',
            status: row.status,
            title: `Delhi Delicious · Delivery ready #${row.reference_code}`,
            body: 'Ready for driver pickup',
            clickPath: '/admin/delivery',
            createdAt: since,
            escalated: (nowMs - Date.parse(since)) / 1000 >= config.ownerSec,
          });
        }

        for (const row of serviceRes || []) {
          const sess = row.table_sessions as unknown as {
            dining_tables?: { table_number?: number };
          };
          const tableNum = sess?.dining_tables?.table_number;
          alerts.push({
            alertKey: `table-service:${row.id}`,
            kind: 'table-service',
            entityId: row.id,
            referenceCode: tableNum != null ? `T-${tableNum}` : 'TABLE',
            orderType: 'dine_in',
            tableNumber: tableNum != null ? String(tableNum) : '',
            status: row.state,
            title: `Delhi Delicious · ${tableNum != null ? `Table ${tableNum}` : 'Table'}`,
            body: `Guest request: ${row.kind}`,
            clickPath: '/admin/tables',
            createdAt: row.created_at,
            escalated: (nowMs - Date.parse(row.created_at)) / 1000 >= config.ownerSec,
          });
        }
      })()
    );
  }

  try { await Promise.all(queries) } catch {
    return NextResponse.json({ok:false,complete:false},{status:503,headers:{'Cache-Control':'private, no-store'}})
  }

  return NextResponse.json({
    ok: true, complete:true,
    serverTime: new Date(nowMs).toISOString(),
    role: user.role,
    pendingCount:alerts.filter(a=>a.kind==='pending-admin').length,
    deliveryCount:alerts.filter(a=>a.kind==='delivery-ready').length,
    alerts:alerts.filter(a=>deviceRes?.data?.is_active!==false && eligible(prefs,a.kind,(nowMs-Date.parse(a.createdAt))/1000,config.ownerSec)).map(a=>({...a,orderNumber:a.referenceCode,repeatSec:a.kind==="approved-kds"?config.kdsRepeatSec:config.intervalSec})),
    config,
  },{headers:{'Cache-Control':'private, no-store'}});
}
