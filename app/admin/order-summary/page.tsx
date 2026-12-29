import {measure} from '@/lib/orders/telemetry';
import { createAdminClient } from '@/lib/supabase/admin';
import {normalizeReference} from '@/lib/tracking';
import { sanitizePostgrestSearchTerm } from '@/lib/security/postgrest';
import { getWarsawDayUtcBounds } from '@/lib/time/warsaw';
import { fromGrosz, summarizeFinancialOrders, toGrosz } from '@/lib/orders/financials';
import React from 'react';
import { createClient } from '@/lib/supabase/server';
import { requireAdminPageRoles } from '@/lib/auth/guards';
import { MANAGEMENT_ROLES } from '@/lib/auth/roles';
import OrderSummaryDashboard from '@/components/admin/order-summary/order-summary-dashboard';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Order Summary — Delhi Delicious Admin',
  description: 'Smart search, advanced filters and customer CRM intelligence.',
};

type Props = {
  searchParams: Promise<{
    query?: string;
    status?: string;
    type?: string;
    payment_status?: string;
    date?: string;
    selected_email?: string;
    stats_from?: string;
    stats_to?: string;
  }>;
};

// ─── Timezone helpers (Europe/Warsaw) ────────────────────────────────────────

function warsawDateStr(d: Date): string {
  const loc = new Date(d.toLocaleString('en-US', { timeZone: 'Europe/Warsaw' }));
  const y = loc.getFullYear();
  const m = String(loc.getMonth() + 1).padStart(2, '0');
  const day = String(loc.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function warsawRange(date: string): [string, string] {
  return [`${date} 00:00:00 Europe/Warsaw`, `${date} 23:59:59 Europe/Warsaw`];
}

// ─── Page ─────────────────────────────────────────────────────────────────────

import {fullQueue} from '@/lib/push/snapshot';

export default async function AdminOrderSummaryPage({ searchParams }: Props) {
  await requireAdminPageRoles(MANAGEMENT_ROLES);
  const supabase = await createClient();

  // 3. Parse search params
  const sp = await searchParams;
  const query = sp.query?.trim() || '';
  const status = sp.status || 'all';
  const type = sp.type || 'all';
  const payment_status = sp.payment_status || 'all';
  const date = sp.date || '';
  const selected_email = sp.selected_email?.trim() || '';

  // Stats date range — defaults to current month in Warsaw timezone
  const nowWarsaw = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Warsaw' }));
  const defaultFrom = `${nowWarsaw.getFullYear()}-${String(nowWarsaw.getMonth() + 1).padStart(2, '0')}-01`;
  const defaultTo = warsawDateStr(new Date());
  const statsFrom = sp.stats_from || defaultFrom;
  const statsTo = sp.stats_to || defaultTo;

  // 4. Build filtered orders query
  let qb = supabase
    .from('orders')
    .select(
      'id, reference_code, customer_name, customer_email, customer_phone, order_type, status, delivery_address, delivery_postal_code, delivery_city, total_amount, items_subtotal, packaging_total, delivery_fee, discount_total, payment_status, payment_method, customer_notes, rejection_reason, cancellation_reason, estimated_time, created_at, approved_at, preparing_at, ready_at, dispatched_at, completed_at, delivery_distance_car_meters'
    )
    .order('created_at', { ascending: false })
    .limit(500); // reasonable cap — prevents huge SSR payloads

  // Status filter
  if (status !== 'all') {
    const dbStatus = status === 'confirmed' ? 'approved' : status;
    qb = qb.eq('status', dbStatus);
  }

  // Type filter
  if (type !== 'all') {
    qb = qb.eq('order_type', type);
  }

  // Payment status filter
  if (payment_status !== 'all') {
    qb = qb.eq('payment_status', payment_status);
  }

  // Date range filter
  if (date) {
    const now = new Date();
    if (date === 'today') {
      const [start, end] = warsawRange(warsawDateStr(now));
      qb = qb.gte('created_at', start).lte('created_at', end);
    } else if (date === 'yesterday') {
      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      const [start, end] = warsawRange(warsawDateStr(yesterday));
      qb = qb.gte('created_at', start).lte('created_at', end);
    } else if (date === 'this_week') {
      const monday = new Date(now);
      const dow = monday.getDay(); // 0 = Sun
      monday.setDate(monday.getDate() - (dow === 0 ? 6 : dow - 1));
      const [start] = warsawRange(warsawDateStr(monday));
      const [, end] = warsawRange(warsawDateStr(now));
      qb = qb.gte('created_at', start).lte('created_at', end);
    } else {
      // Custom ISO date string (YYYY-MM-DD)
      const [start, end] = warsawRange(date);
      qb = qb.gte('created_at', start).lte('created_at', end);
    }
  }

  // Safe multi-field search
  const reference = normalizeReference(query);
  if (reference) {
    qb = qb.eq('reference_code', reference);
  } else if (query) {
    const safeTerm = sanitizePostgrestSearchTerm(query);
    if (safeTerm) {
      qb = qb.or(
        [
          `customer_name.ilike.%${safeTerm}%`,
          `customer_email.ilike.%${safeTerm}%`,
          `customer_phone.ilike.%${safeTerm}%`,
          `delivery_address.ilike.%${safeTerm}%`,
          `delivery_postal_code.ilike.%${safeTerm}%`,
          `reference_code.ilike.%${safeTerm}%`,
        ].join(',')
      );
    }
  }

  // Stats computation in Europe/Warsaw + integer grosz
  const { startUtcIso: statsStart, endExclusiveUtcIso: statsEndExclusive } =
    getWarsawDayUtcBounds(statsFrom, statsTo);

  async function report(){
    const {data,error}=await createAdminClient().rpc('dd_sales_summary_v1',{p_start:statsStart,p_end:statsEndExclusive});
    if(!error && data)return data;
    if(error?.code!=='PGRST202' && error?.code!=='42883')throw Error('Sales report unavailable');
    // During rolling deployment keep existing calculations until the function is available.
    const statsOrders = await fullQueue((from,to)=>supabase
      .from('orders')
      .select('id, total_amount, items_subtotal, packaging_total, delivery_fee, discount_total, order_type, status, payment_method, payment_status, delivery_distance_car_meters',{count:'exact'})
      .gte('created_at', statsStart)
      .lt('created_at', statsEndExclusive).order('id').range(from,to));

    const allStatsOrders = (statsOrders || []) as any[];
    const allSummary = summarizeFinancialOrders(allStatsOrders);
    const completedOrders = allStatsOrders.filter((o: any) => o.status === 'completed');
    const completedSummary = summarizeFinancialOrders(completedOrders);

    const avgOrderValue =
      completedSummary.paidCount > 0
        ? fromGrosz(Math.round(completedSummary.grosz.paidRevenue / completedSummary.paidCount))
        : 0;

    const deliveryWithDist = allStatsOrders.filter(
      (o: any) =>
        o.order_type === 'delivery' &&
        o.status !== 'cancelled' &&
        o.status !== 'rejected' &&
        o.delivery_distance_car_meters != null &&
        o.delivery_distance_car_meters > 0
    );
    const avgDeliveryDistanceKm =
      deliveryWithDist.length > 0
        ? deliveryWithDist.reduce((sum: number, o: any) => sum + Number(o.delivery_distance_car_meters), 0) /
          deliveryWithDist.length /
          1000
        : 0;

    return {
      grossSales: completedSummary.completedRevenue,
      totalSales: completedSummary.paidRevenue,
      paidRevenue: completedSummary.paidRevenue,
      unpaidRevenue: completedSummary.unpaidRevenue,
      totalOrders: allSummary.totalOrdersCount,
      avgOrderValue,
      deliveryCount: allSummary.deliveryCount,
      takeawayCount: allSummary.takeawayCount,
      dineInCount: allSummary.dineInCount,
      cancelledRejectedCount: allSummary.cancelledCount + allSummary.rejectedCount,
      cashTotal: completedSummary.paidCashTotal,
      cardTotal: completedSummary.paidCardTotal,
      onlineTotal: completedSummary.paidOnlineTotal,
      avgDeliveryDistanceKm,
    };
  }
  const [{data:orders,error:ordersError},stats]=await Promise.all([qb,measure('sales-report',report)]);
  if (ordersError) {
    console.error('[OrderSummary] Failed to fetch orders:', ordersError);
  }
  const safeOrders = (orders || []) as any[];

  // 5. Customer CRM data — fetched only when a customer email is selected
  let selectedCustomer: { name: string; email: string; phone: string } | null = null;
  let crmStats: { totalOrders: number; ltv: number; aov: number } | null = null;
  let pastOrders: any[] = [];
  let favoriteDishes: any[] = [];

  if (selected_email) {
    // Resolve display info from the orders list (fast, no extra DB round trip)
    const matchingOrder = safeOrders.find(
      (o) => o.customer_email === selected_email
    );
    if (matchingOrder) {
      selectedCustomer = {
        name: matchingOrder.customer_name,
        email: matchingOrder.customer_email,
        phone: matchingOrder.customer_phone,
      };
    } else {
      // Email may have been passed directly in URL without being in the current filter view
      // Do a lightweight fetch to resolve the name
      const { data: fallbackOrder } = await supabase
        .from('orders')
        .select('customer_name, customer_email, customer_phone')
        .eq('customer_email', selected_email)
        .limit(1)
        .single();
      if (fallbackOrder) {
        selectedCustomer = {
          name: fallbackOrder.customer_name,
          email: fallbackOrder.customer_email,
          phone: fallbackOrder.customer_phone,
        };
      }
    }

    // Run CRM data fetches in parallel
    const [statsRes, pastRes, dishRes] = await Promise.all([
      // CRM stats — completed orders only
      supabase
        .from('orders')
        .select('total_amount')
        .eq('customer_email', selected_email)
        .eq('status', 'completed'),

      // Full order history (all statuses)
      supabase
        .from('orders')
        .select('id, reference_code, created_at, order_type, total_amount, status, delivery_fee, payment_method, payment_status')
        .eq('customer_email', selected_email)
        .order('created_at', { ascending: false }),

      // Dish frequency — join order_items → orders (exclude cancelled/rejected)
      supabase
        .from('order_items')
        .select('item_name_en, item_name_pl, quantity, orders!inner(customer_email, status)')
        .eq('orders.customer_email', selected_email)
        .not('orders.status', 'in', '("cancelled","rejected")'),
    ]);

    // Build CRM stats in integer grosz
    if (statsRes.data && statsRes.data.length > 0) {
      const totalOrders = statsRes.data.length;
      const ltvGrosz = statsRes.data.reduce((acc, o) => acc + toGrosz(o.total_amount), 0);
      const ltv = fromGrosz(ltvGrosz);
      const aov = fromGrosz(Math.round(ltvGrosz / totalOrders));
      crmStats = { totalOrders, ltv, aov };
    } else {
      // Customer exists but has no completed orders — still show zero stats
      crmStats = { totalOrders: 0, ltv: 0, aov: 0 };
    }

    // Past orders list
    if (pastRes.data) {
      pastOrders = pastRes.data;
    }

    // Favorite dishes — aggregate by item name
    if (dishRes.data) {
      const dishMap: Record<string, { nameEn: string; namePl: string; count: number }> = {};
      dishRes.data.forEach((item) => {
        const key = item.item_name_en || item.item_name_pl || 'Unknown';
        if (!dishMap[key]) {
          dishMap[key] = {
            nameEn: item.item_name_en || '',
            namePl: item.item_name_pl || '',
            count: 0,
          };
        }
        dishMap[key].count += item.quantity || 0;
      });
      favoriteDishes = Object.values(dishMap)
        .sort((a, b) => b.count - a.count)
        .slice(0, 3);
    }
  }

  return (
    <OrderSummaryDashboard
      initialOrders={safeOrders}
      filters={{
        query,
        status,
        type,
        payment_status,
        date,
        selected_email,
      }}
      selectedCustomer={selectedCustomer}
      crmStats={crmStats}
      pastOrders={pastOrders}
      favoriteDishes={favoriteDishes}
      stats={stats}
      statsFrom={statsFrom}
      statsTo={statsTo}
    />
  );
}
