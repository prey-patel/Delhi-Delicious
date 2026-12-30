import {normalizeReference} from '@/lib/tracking';
import React from 'react';
import { createClient } from '@/lib/supabase/server';
import { requireAdminPageRoles } from '@/lib/auth/guards';
import { getWarsawDateStr, getWarsawDayUtcBounds, addDaysWarsaw, getDayOfWeekWarsaw } from '@/lib/time/warsaw';
import { sanitizePostgrestSearchTerm } from '@/lib/security/postgrest';
import OrdersDashboard from '@/components/admin/orders/orders-dashboard';

export const dynamic = 'force-dynamic';

type Props = {
  searchParams: Promise<{
    status?: string;
    type?: string;
    date?: string;
    query?: string;
    payment_status?: string;
    historyPage?: string;
  }>;
};

export default async function AdminOrdersPage({ searchParams }: Props) {
  const profile=await requireAdminPageRoles('orders');
  const supabase = await createClient();

  // 3. Calculate timezone bounds for completed orders today (Warsaw)
  const todayLocalDate = getWarsawDateStr();
  const { startUtcIso: todayStart, endExclusiveUtcIso } = getWarsawDayUtcBounds(todayLocalDate);
  const todayEnd = new Date(Date.parse(endExclusiveUtcIso) - 1).toISOString();

  // 4. Gather global statistics
  const countActive = () => Promise.all([
    supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending'),
    supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .in('status', ['approved', 'preparing']),
    supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .in('status', ['ready_for_pickup', 'out_for_delivery']),
  ]);
  const completedToday = supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'completed')
      .gte('completed_at', todayStart)
      .lte('completed_at', todayEnd);

  // 5. Build filtered orders query
  const resolvedSearchParams = await searchParams;
  const status = resolvedSearchParams.status || 'all';
  const type = resolvedSearchParams.type || 'all';
  const date = resolvedSearchParams.date || '';
  const query = resolvedSearchParams.query || '';
  const payment_status = resolvedSearchParams.payment_status || 'all';

  const unfiltered = status === 'all' && type === 'all' && payment_status === 'all' && !query && !date;
  function filteredOrders(countRows = false) {
    let queryBuilder = supabase
      .from('orders')
      .select('id,customer_name,customer_email,customer_phone,order_type,status,delivery_address,delivery_postal_code,delivery_city,delivery_fee,items_subtotal,packaging_total,other_charges_total,discount_total,pos_cash,pos_card,total_amount,payment_status,payment_method,reference_code,estimated_time,rejection_reason,cancellation_reason,customer_notes,created_at,updated_at,delivery_geocoding_status,delivery_distance_car_meters,delivery_duration_car_seconds,delivery_distance_walk_meters,delivery_duration_walk_seconds,delivery_distance_error,suggested_delivery_fee_amount,dining_tables(table_number)', countRows ? { count: 'exact' } : {})
      .order('created_at', { ascending: false }).order('id');

    if (status === 'in_progress') {
      queryBuilder = queryBuilder.in('status', ['approved','preparing']);
    } else if (status === 'ready') {
      queryBuilder = queryBuilder.in('status', ['ready_for_pickup','out_for_delivery']);
    } else if (status === 'completed_today') {
      queryBuilder = queryBuilder.eq('status','completed').gte('completed_at',todayStart).lte('completed_at',todayEnd);
    } else if (status !== 'all') {
      // Map 'confirmed' search filter to database status 'approved'
      const dbStatus = status === 'confirmed' ? 'approved' : status;
      queryBuilder = queryBuilder.eq('status', dbStatus);
    }

    if (type !== 'all') {
      queryBuilder = queryBuilder.eq('order_type', type);
    }

    if (payment_status !== 'all') {
      queryBuilder = queryBuilder.eq('payment_status', payment_status);
    }

    if (date) {
      const todayLocalDate = getWarsawDateStr();
      if (date === 'today') {
        const { startUtcIso, endExclusiveUtcIso } = getWarsawDayUtcBounds(todayLocalDate);
        queryBuilder = queryBuilder.gte('created_at', startUtcIso).lt('created_at', endExclusiveUtcIso);
      } else if (date === 'yesterday') {
        const yesterdayLocalDate = addDaysWarsaw(todayLocalDate, -1);
        const { startUtcIso, endExclusiveUtcIso } = getWarsawDayUtcBounds(yesterdayLocalDate);
        queryBuilder = queryBuilder.gte('created_at', startUtcIso).lt('created_at', endExclusiveUtcIso);
      } else if (date === 'this_week') {
        const dow = getDayOfWeekWarsaw(todayLocalDate); // 0=Sun..6=Sat
        const mondayOffset = -(dow === 0 ? 6 : dow - 1);
        const mondayLocalDate = addDaysWarsaw(todayLocalDate, mondayOffset);
        const { startUtcIso, endExclusiveUtcIso } = getWarsawDayUtcBounds(mondayLocalDate, todayLocalDate);
        queryBuilder = queryBuilder.gte('created_at', startUtcIso).lt('created_at', endExclusiveUtcIso);
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        const { startUtcIso, endExclusiveUtcIso } = getWarsawDayUtcBounds(date);
        queryBuilder = queryBuilder.gte('created_at', startUtcIso).lt('created_at', endExclusiveUtcIso);
      }
    }

    const reference=normalizeReference(query);
    if(reference){
      queryBuilder=queryBuilder.eq('reference_code',reference);
    } else if (query) {
      const safeQuery = sanitizePostgrestSearchTerm(query);
      if (safeQuery) {
        queryBuilder = queryBuilder.or(`customer_name.ilike.%${safeQuery}%,customer_email.ilike.%${safeQuery}%,customer_phone.ilike.%${safeQuery}%,delivery_address.ilike.%${safeQuery}%,delivery_postal_code.ilike.%${safeQuery}%,reference_code.ilike.%${safeQuery}%`);
      }
    }
    return queryBuilder;
  }

  const historyPage = Math.min(1000000, Math.max(1, Math.floor(Number(resolvedSearchParams.historyPage)) || 1));
  const size = 30;
  const start = (historyPage - 1) * size;
  const closed = ['completed', 'rejected', 'cancelled'];
  const [globalCounts, completedTodayRes, live, history] =
    await Promise.all([
      unfiltered ? null : countActive(),
      completedToday,
      filteredOrders(unfiltered).not('status', 'in', '(' + closed.join(',') + ')'),
      filteredOrders().in('status', closed).range(start, start + size)
    ]);
  const ordersError = live.error || history.error;
  // A ticket can close between the two reads. Prefer the completed row.
  const rows = [...(live.data ?? []), ...(history.data ?? []).slice(0, size)];
  const orders = Array.from(new Map(rows.map(row => [row.id, row] as const)).values())
    .sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at));

  // Derive badges only from a complete, unfiltered response. Retain exact
  // global counts on filtered views and if PostgREST caps the result.
  const active = live.data ?? [];
  const [pendingRes, confirmedRes, readyRes] = globalCounts ?? (
    !live.error && live.count === active.length ? [
      { count: active.filter(row => row.status === 'pending').length },
      { count: active.filter(row => ['approved','preparing'].includes(row.status)).length },
      { count: active.filter(row => ['ready_for_pickup','out_for_delivery'].includes(row.status)).length }
    ] : await countActive()
  );
  const metrics = {
    pendingCount: pendingRes.count || 0,
    confirmedCount: confirmedRes.count || 0,
    readyCount: readyRes.count || 0,
    completedCount: completedTodayRes.count || 0,
  };

  if (ordersError) {
    console.error('Error fetching orders list in admin dashboard:', ordersError);
  }

  const formattedOrders = (orders || []).map(order => {
    const diningTable = (order as any).dining_tables;
    return {
      ...order,
      table_number: diningTable ? diningTable.table_number : null
    };
  });

  return (
    <OrdersDashboard canSell={profile.permissions.includes('pos') || profile.permissions.includes('pos_table')}
      historyPage={historyPage}
      hasOlder={(history.data?.length ?? 0) > size}
      initialOrders={formattedOrders as any[]}
      metrics={metrics}
      filters={{
        status,
        type,
        date,
        query,
        payment_status
      }}
    />
  );
}
