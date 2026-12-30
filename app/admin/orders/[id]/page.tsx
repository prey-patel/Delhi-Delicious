import React from 'react';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireAdminPageRoles } from '@/lib/auth/guards';
import OrderDetailsClient from '@/components/admin/orders/order-details-client';

export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ id: string }>;
};

export default async function AdminOrderDetailPage({ params }: Props) {
  const { id } = await params;
  await requireAdminPageRoles('orders');
  const supabase = await createClient();

  // 3-5. Load order, items, and status timeline in parallel
  const [
    { data: order, error: orderError },
    { data: items, error: itemError },
    { data: timeline },
  ] = await Promise.all([
    supabase
      .from('orders')
      .select(
        'id, reference_code, customer_name, customer_email, customer_phone, order_type, status, delivery_address, delivery_postal_code, delivery_city, delivery_fee, items_subtotal, packaging_total, total_amount, other_charges_total, discount_total, pos_cash, pos_card, assigned_driver_id, driver:profiles!orders_assigned_driver_id_fkey(full_name), payment_status, payment_method, estimated_time, rejection_reason, cancellation_reason, customer_notes, admin_notes, created_at, approved_at, preparing_at, ready_at, dispatched_at, completed_at, delivery_geocoded_address, delivery_geocoding_status, delivery_distance_car_meters, delivery_duration_car_seconds, delivery_distance_walk_meters, delivery_duration_walk_seconds, delivery_distance_calculated_at, delivery_distance_error, suggested_delivery_fee_amount, delivery_latitude, delivery_longitude, dining_tables(table_number)'
      )
      .eq('id', id)
      .single(),
    supabase
      .from('order_items')
      .select('id, menu_item_id, item_name_en, item_name_pl, quantity, unit_price, line_total, customer_notes')
      .eq('order_id', id),
    supabase
      .from('order_status_events')
      .select(`
      id,
      new_status,
      created_at,
      metadata,
      profiles (
        full_name,
        role
      )
    `)
      .eq('order_id', id)
      .order('created_at', { ascending: true }),
  ]);

  if (orderError || !order) {
    notFound();
  }

  // 6. Gather customer CRM stats in parallel
  let crmStats = {
    totalOrders: 0,
    ltv: 0,
    aov: 0
  };
  let pastOrders: any[] = [];
  let favoriteDishes: any[] = [];

  if (order.customer_email) {
    const [
      { data: statsData },
      { data: pastOrdersData },
      { data: customerOrderItems },
    ] = await Promise.all([
      supabase
        .from('orders')
        .select('total_amount')
        .eq('customer_email', order.customer_email)
        .eq('status', 'completed'),
      supabase
        .from('orders')
        .select('id, reference_code, created_at, order_type, total_amount, status, delivery_fee, payment_method, payment_status')
        .eq('customer_email', order.customer_email)
        .neq('id', id)
        .order('created_at', { ascending: false })
        .limit(50),
      supabase
        .from('order_items')
        .select('item_name_pl, item_name_en, quantity, orders!inner(customer_email)')
        .eq('orders.customer_email', order.customer_email)
        .limit(300),
    ]);

    if (statsData && statsData.length > 0) {
      const totalAmountList = statsData.map(o => Number(o.total_amount));
      const totalOrdersCount = totalAmountList.length;
      const ltvVal = totalAmountList.reduce((acc, curr) => acc + curr, 0);
      const aovVal = ltvVal / totalOrdersCount;
      crmStats = {
        totalOrders: totalOrdersCount,
        ltv: ltvVal,
        aov: aovVal
      };
    }

    if (pastOrdersData) {
      pastOrders = pastOrdersData;
    }

    if (customerOrderItems) {
      const dishCounts: Record<string, { nameEn: string; namePl: string; count: number }> = {};
      customerOrderItems.forEach(item => {
        const key = item.item_name_en || item.item_name_pl || 'Unknown';
        if (!dishCounts[key]) {
          dishCounts[key] = {
            nameEn: item.item_name_en || '',
            namePl: item.item_name_pl || '',
            count: 0
          };
        }
        dishCounts[key].count += item.quantity || 0;
      });

      favoriteDishes = Object.values(dishCounts)
        .sort((a, b) => b.count - a.count)
        .slice(0, 3);
    }
  }

  const diningTable = (order as any).dining_tables;
  const formattedOrder = {
    ...order,
    has_driver: Boolean(order.assigned_driver_id),
    driver_name: (Array.isArray(order.driver) ? order.driver[0] : order.driver)?.full_name ?? null,
    table_number: diningTable ? diningTable.table_number : null
  };

  // 7. Load review if exists
  const { data: review } = await supabase
    .from('reviews')
    .select('rating, comment')
    .eq('order_id', id)
    .maybeSingle();

  const normalizedTimeline = (timeline || []).map((ev: any) => ({
    ...ev,
    profiles: Array.isArray(ev.profiles) ? (ev.profiles[0] ?? null) : (ev.profiles ?? null),
  }));

  return (
    <OrderDetailsClient
      order={formattedOrder}
      items={items || []}
      itemError={!!itemError}
      timeline={normalizedTimeline}
      crmStats={crmStats}
      pastOrders={pastOrders}
      favoriteDishes={favoriteDishes}
      review={review}
    />
  );
}
