'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { validateDeliveryAccess } from '@/lib/auth/guards';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { tableState, type ServiceKind } from '@/lib/table-service';
import {
  buildWaiterTableRow,
  extractReadyPassTickets,
  type WaiterCall,
  type WaiterOrder,
} from '@/lib/tables/waiter-board';

const uuidSchema = z.string().uuid();

export async function serviceBoard() {
  await validateDeliveryAccess();
  const db = createAdminClient();
  const now = new Date().toISOString();

  const [tables, sessions, reservations, feedback] = await Promise.all([
    db
      .from('dining_tables')
      .select('id, table_number, section, capacity, is_active')
      .order('table_number'),
    db
      .from('table_sessions')
      .select('id, table_id, customer_name, started_at, table_service(id, kind, state, details, created_at)')
      .eq('status', 'active'),
    db
      .from('reservations')
      .select('table_id')
      .eq('status', 'confirmed')
      .lte('reservation_start_at', new Date(Date.now() + 1800000).toISOString())
      .gt('reservation_end_at', now),
    db
      .from('table_service')
      .select('id, details, created_at, table_sessions!inner(dining_tables!inner(table_number))')
      .eq('kind', 'feedback')
      .order('created_at', { ascending: false })
      .limit(12),
  ]);

  if (tables.error || sessions.error || reservations.error || feedback.error) {
    throw Error('Table service unavailable');
  }

  const activeSessionIds = (sessions.data || []).map((s) => String(s.id));
  const { data: activeOrdersData, error: ordersError } =
    activeSessionIds.length > 0
      ? await db
          .from('orders')
          .select(
            'id, reference_code, status, payment_status, payment_method, total_amount, created_at, approved_at, preparing_at, ready_at, completed_at, customer_notes, table_id, table_session_id, items:order_items(id, item_name_pl, item_name_en, quantity, unit_price, customer_notes)'
          )
          .eq('order_type', 'dine_in')
          .in('table_session_id', activeSessionIds)
          .not('status', 'in', '("cancelled","rejected")')
          .order('created_at', { ascending: true })
      : { data: [], error: null };

  if (ordersError) {
    throw Error('Table orders unavailable');
  }

  const ordersBySession = new Map<string, WaiterOrder[]>();
  for (const rawOrder of activeOrdersData || []) {
    const sid = rawOrder.table_session_id ? String(rawOrder.table_session_id) : '';
    if (!sid) continue;
    const normalized: WaiterOrder = {
      id: String(rawOrder.id),
      reference_code: String(rawOrder.reference_code ?? ''),
      status: String(rawOrder.status ?? ''),
      payment_status: String(rawOrder.payment_status ?? 'pending'),
      payment_method: String(rawOrder.payment_method ?? 'cash_at_table'),
      total_amount: Number(rawOrder.total_amount ?? 0),
      created_at: String(rawOrder.created_at ?? ''),
      approved_at: rawOrder.approved_at ? String(rawOrder.approved_at) : null,
      preparing_at: rawOrder.preparing_at ? String(rawOrder.preparing_at) : null,
      ready_at: rawOrder.ready_at ? String(rawOrder.ready_at) : null,
      completed_at: rawOrder.completed_at ? String(rawOrder.completed_at) : null,
      customer_notes: typeof rawOrder.customer_notes === 'string' ? rawOrder.customer_notes : null,
      table_id: rawOrder.table_id ? String(rawOrder.table_id) : null,
      table_session_id: sid,
      items: Array.isArray(rawOrder.items)
        ? rawOrder.items.map((it: any) => ({
            id: String(it.id),
            item_name_pl: String(it.item_name_pl ?? ''),
            item_name_en: String(it.item_name_en ?? ''),
            quantity: Number(it.quantity ?? 1),
            unit_price: Number(it.unit_price ?? 0),
            customer_notes: typeof it.customer_notes === 'string' ? it.customer_notes : null,
          }))
        : [],
    };
    const bucket = ordersBySession.get(sid);
    if (bucket) {
      bucket.push(normalized);
    } else {
      ordersBySession.set(sid, [normalized]);
    }
  }

  const rows = (tables.data || []).map((table) => {
    const session = (sessions.data || []).find((s) => s.table_id === table.id) ?? null;
    const calls: WaiterCall[] = (session?.table_service || [])
      .filter((r: any) => r.state !== 'done')
      .map((r: any) => ({
        id: String(r.id),
        kind: r.kind as ServiceKind,
        state: String(r.state),
        created: String(r.created_at),
        details: (r.details || {}) as WaiterCall['details'],
      }));
    const reserved = (reservations.data || []).some((r) => r.table_id === table.id);
    const sessionOrders = session ? ordersBySession.get(String(session.id)) || [] : [];

    return buildWaiterTableRow({
      table: {
        id: String(table.id),
        table_number: Number(table.table_number),
        section: table.section,
        capacity: table.capacity,
        is_active: Boolean(table.is_active),
      },
      session: session
        ? {
            id: String(session.id),
            customer_name: session.customer_name,
            started_at: session.started_at,
          }
        : null,
      sessionOrders,
      reserved,
      calls,
      computeState: tableState,
    });
  });

  const readyPass = extractReadyPassTickets(rows);

  return {
    rows,
    readyPass,
    feedback: (feedback.data || []).map((r: any) => ({
      id: r.id,
      created: r.created_at,
      rating: r.details?.rating,
      note: r.details?.note,
      number: (r.table_sessions as unknown as { dining_tables: { table_number: number } })
        .dining_tables.table_number,
    })),
  };
}

export async function handleService(id: string, done: boolean) {
  const user = await validateDeliveryAccess();
  const validId = uuidSchema.parse(id);
  const { data, error } = await createAdminClient()
    .from('table_service')
    .update({
      state: done ? 'done' : 'accepted',
      handled_by: user,
      finished_at: done ? new Date().toISOString() : null,
    })
    .eq('id', validId)
    .eq('state', done ? 'accepted' : 'waiting')
    .select('id')
    .single();
  if (!error && data) {
    try {
      const push = await import('@/lib/push/dispatch-order-push');
      await push.dispatchOrderAcknowledged?.(validId, ['table-service'], user);
    } catch {
      // Optional push acknowledgement
    }
    return true;
  }
  return false;
}

/**
 * Waiter action: marks a dine-in kitchen-ready round as served to the table
 * WITHOUT altering payment_status (table check remains open until settled).
 */
export async function markDineInOrderServedAction(
  orderId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await validateDeliveryAccess();
    const validId = uuidSchema.parse(orderId);
    const supabase = await createClient();
    const now = new Date().toISOString();

    const { data, error } = await supabase
      .from('orders')
      .update({
        status: 'completed',
        completed_at: now,
        updated_at: now,
      })
      .eq('id', validId)
      .eq('order_type', 'dine_in')
      .eq('status', 'ready_for_pickup')
      .select('id')
      .maybeSingle();

    if (error) {
      console.error('markDineInOrderServedAction DB error:', error);
      return { success: false, error: error.message || 'Could not mark order served.' };
    }

    if (!data) {
      const { data: existing } = await supabase
        .from('orders')
        .select('status')
        .eq('id', validId)
        .maybeSingle();

      if (existing?.status === 'completed') {
        return { success: true };
      }
      return {
        success: false,
        error: 'Order is no longer waiting at pass. Please refresh.',
      };
    }

    revalidatePath('/admin/tables', 'layout');
    revalidatePath('/admin/orders', 'layout');
    revalidatePath('/admin/kds', 'layout');
    revalidatePath('/[locale]/table', 'layout');
    return { success: true };
  } catch (err: any) {
    console.error('markDineInOrderServedAction error:', err);
    return { success: false, error: err?.message || 'Server error occurred.' };
  }
}
