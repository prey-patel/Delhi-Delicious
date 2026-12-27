import {fullQueue} from '@/lib/push/snapshot';
import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getWarsawDateDetails, isTimeBetween } from "@/lib/public/opening-hours";
import { addDaysWarsaw, getWarsawDateStr, getWarsawDayUtcBounds } from "@/lib/time/warsaw";
import { fromGrosz, isVoidOrderStatus, normalizeOrderTypeChannel, summarizeFinancialOrders, toGrosz } from "@/lib/orders/financials";

export interface DashboardData {
  pendingReservations: number;
  todayReservations: number;
  activeOrders: number;
  kdsQueue: number;

  todayRevenue: number;
  yesterdayRevenue: number;
  deliveryCount: number;
  takeawayCount: number;
  dineInCount: number;
  totalOrdersToday: number;
  paidCashRevenue?: number;
  paidCardRevenue?: number;
  paidOnlineRevenue?: number;
  unpaidOrdersCount?: number;
  unpaidRevenue?: number;
  mostPopularItem: {
    namePl: string;
    nameEn: string;
    imageUrl: string | null;
    orderCount: number;
  } | null;
  openingStatus: {
    isOpen: boolean;
    todayOpenTime: string | null;
    todayCloseTime: string | null;
    openedSinceMinutes: number | null;
  };

  salesTrend: { date: string; revenue: number; orders: number }[];
  avgOrderValue: number;
  avgPrepTimeMinutes: number;
  recentActivity: {
    id: string;
    type: 'order_status' | 'reservation_status' | 'admin_action';
    title: string;
    subtitle: string;
    timestamp: string;
    icon: string;
  }[];

  upcomingReservations: {
    id: string;
    time: string;
    customerName: string;
    guestsCount: number;
    customerPhone: string;
    tableNumber: number | null;
  }[];
}

function getOrderIconKey(status: string): string {
  switch (status) {
    case 'pending': return 'orderPending';
    case 'approved': return 'orderApproved';
    case 'preparing': return 'orderPreparing';
    case 'ready_for_pickup': return 'orderReady';
    case 'out_for_delivery': return 'orderDelivery';
    case 'completed': return 'orderCompleted';
    case 'rejected': return 'orderRejected';
    case 'cancelled': return 'orderCancelled';
    default: return 'orderPending';
  }
}

function getReservationIconKey(status: string): string {
  switch (status) {
    case 'pending': return 'resPending';
    case 'confirmed': return 'resConfirmed';
    case 'rejected': return 'resRejected';
    case 'cancelled': return 'resCancelled';
    case 'completed': return 'resCompleted';
    case 'no_show': return 'resNoShow';
    default: return 'resPending';
  }
}

export async function fetchDashboardData(locale: string = 'pl'): Promise<DashboardData> {
  const adminClient = createAdminClient();

  const todayStr = getWarsawDateStr();
  const yesterdayStr = addDaysWarsaw(todayStr, -1);

  const todayRaw = getWarsawDayUtcBounds(todayStr);
  const yesterdayRaw = getWarsawDayUtcBounds(yesterdayStr);
  const todayBounds = {
    start: todayRaw.startUtcIso,
    end: new Date(Date.parse(todayRaw.endExclusiveUtcIso) - 1).toISOString(),
  };
  const yesterdayBounds = {
    start: yesterdayRaw.startUtcIso,
    end: new Date(Date.parse(yesterdayRaw.endExclusiveUtcIso) - 1).toISOString(),
  };

  const last7DaysStrings: string[] = [];
  for (let i = 6; i >= 0; i--) {
    last7DaysStrings.push(addDaysWarsaw(todayStr, -i));
  }
  const trendRaw = getWarsawDayUtcBounds(last7DaysStrings[0], last7DaysStrings[6]);
  const trendBounds = {
    start: trendRaw.startUtcIso,
    end: new Date(Date.parse(trendRaw.endExclusiveUtcIso) - 1).toISOString(),
  };

  // Run all queries in parallel
  const [
    pendingRes,
    todayResCount,
    activeOrd,
    kdsQueueCount,
    todayOrders,
    yesterdayOrders,
    trendOrders,
    todayOrderItems,
    upcomingReservations,
    orderStatusEvents,
    resStatusEvents,
    adminActivityLogs,
    serviceHoursRes,
    opStatusRes,
    holidayRes
  ] = await Promise.all([
    // 1. Pending reservations
    adminClient
      .from('reservations')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending'),

    // 2. Today's reservations count
    adminClient
      .from('reservations')
      .select('id', { count: 'exact', head: true })
      .gte('reservation_start_at', todayBounds.start)
      .lte('reservation_start_at', todayBounds.end)
      .in('status', ['pending', 'confirmed']),

    // 3. Active orders count
    adminClient
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .in('status', ['pending', 'approved', 'preparing', 'ready_for_pickup', 'out_for_delivery']),

    // 4. KDS queue count
    adminClient
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'preparing'),

    // 5. Today's orders
    fullQueue((from,to)=>adminClient
      .from('orders')
      .select('id, status, payment_status, payment_method, total_amount, items_subtotal, packaging_total, delivery_fee, discount_total, order_type, preparing_at, ready_at',{count:'exact'})
      .gte('created_at', todayBounds.start)
      .lte('created_at', todayBounds.end).order('id').range(from,to)).then(data=>({data,error:null})),

    // 6. Yesterday's orders
    fullQueue((from,to)=>adminClient
      .from('orders')
      .select('id, total_amount, status, payment_status',{count:'exact'})
      .gte('created_at', yesterdayBounds.start)
      .lte('created_at', yesterdayBounds.end).order('id').range(from,to)).then(data=>({data,error:null})),

    // 7. Last 7 days orders (for sales trend)
    fullQueue((from,to)=>adminClient
      .from('orders')
      .select('id, created_at, total_amount, status, payment_status',{count:'exact'})
      .gte('created_at', trendBounds.start)
      .lte('created_at', trendBounds.end).order('id').range(from,to)).then(data=>({data,error:null})),

    // 8. Today's order items
    adminClient
      .from('order_items')
      .select(`
        quantity,
        menu_item_id,
        item_name_en,
        item_name_pl,
        menu_items(image_url),
        orders!inner (
          created_at,
          status,
          payment_status
        )
      `)
      .gte('orders.created_at', todayBounds.start)
      .lte('orders.created_at', todayBounds.end),

    // 9. Upcoming reservations
    adminClient
      .from('reservations')
      .select('id, reference_code, reservation_start_at, customer_name, guests_count, customer_phone, table_id, dining_tables (table_number)')
      .gte('reservation_start_at', todayBounds.start)
      .lte('reservation_start_at', todayBounds.end)
      .in('status', ['pending', 'confirmed'])
      .order('reservation_start_at', { ascending: true })
      .limit(5),

    // 10. Order status events (last 10)
    adminClient
      .from('order_status_events')
      .select(`
        id,
        created_at,
        new_status,
        orders (
          customer_name, reference_code
        )
      `)
      .order('created_at', { ascending: false })
      .limit(10),

    // 11. Reservation status events (last 10)
    adminClient
      .from('reservation_status_events')
      .select(`
        id,
        created_at,
        new_status,
        reservations (
          customer_name, reference_code
        )
      `)
      .order('created_at', { ascending: false })
      .limit(10),

    // 12. Admin activity logs (last 10)
    adminClient
      .from('admin_activity_logs')
      .select(`
        id,
        created_at,
        action,
        profiles (
          full_name
        )
      `)
      .order('created_at', { ascending: false })
      .limit(10),

    // 13. Service hours
    adminClient
      .from('service_hours')
      .select('service_type, day_of_week, slot_number, open_time, close_time, is_closed, display_order')
      .in('service_type', ['dine_in', 'delivery'])
      .order('day_of_week', { ascending: true })
      .order('display_order', { ascending: true }),

    // 14. Operational status
    adminClient
      .from('operational_status')
      .select('delivery_enabled, takeaway_enabled, reservations_enabled, dine_in_status, dine_in_ordering_enabled, kitchen_busy_mode')
      .maybeSingle(),

    // 15. Holiday closures
    adminClient
      .from('holiday_closures')
      .select('id, date, title_pl, title_en, affected_service, is_closed, custom_open_time, custom_close_time')
      .eq('date', todayStr)
  ]);

  if (todayOrders.error) throw todayOrders.error;
  if (yesterdayOrders.error) throw yesterdayOrders.error;
  if (trendOrders.error) throw trendOrders.error;
  if (todayOrderItems.error) throw todayOrderItems.error;
  if (upcomingReservations.error) throw upcomingReservations.error;

  const todayOrdersData = todayOrders.data || [];
  const yesterdayOrdersData = yesterdayOrders.data || [];
  const trendOrdersData = trendOrders.data || [];
  const todayOrderItemsData = (todayOrderItems.data as any[]) || [];
  const upcomingResData = upcomingReservations.data || [];

  // Calculate today's financials in integer grosz (excluding cancelled/rejected from sales)
  const completedPaidToday = todayOrdersData.filter(
    (o) => o.status === 'completed' && o.payment_status === 'paid'
  );
  const completedPaidSummary = summarizeFinancialOrders(completedPaidToday);
  const todayFinancialSummary = summarizeFinancialOrders(todayOrdersData.filter(o=>o.status==='completed'));

  const todayRevenue = completedPaidSummary.paidRevenue;
  const todayPaidCompletedCount = completedPaidSummary.completedCount;
  let deliveryCount = 0;
  let takeawayCount = 0;
  let dineInCount = 0;
  let totalPrepTimeSum = 0;
  let totalPrepTimeCount = 0;

  const seenTodayIds = new Set<string>();
  todayOrdersData.forEach(o => {
    if (o.id) {
      if (seenTodayIds.has(o.id)) return;
      seenTodayIds.add(o.id);
    }
    if (!isVoidOrderStatus(o.status)) {
      const channel = normalizeOrderTypeChannel(o.order_type);
      if (channel === 'delivery') deliveryCount++;
      else if (channel === 'takeaway') takeawayCount++;
      else dineInCount++;
    }

    if (o.preparing_at && o.ready_at) {
      const prepTime = (new Date(o.ready_at).getTime() - new Date(o.preparing_at).getTime()) / 60000;
      if (prepTime > 0) {
        totalPrepTimeSum += prepTime;
        totalPrepTimeCount++;
      }
    }
  });

  // Calculate yesterday's revenue safely in grosz
  const yesterdayCompletedPaid = yesterdayOrdersData.filter(
    (o) => o.status === 'completed' && o.payment_status === 'paid'
  );
  const yesterdayRevenue = summarizeFinancialOrders(yesterdayCompletedPaid).paidRevenue;

  // Calculate most popular item
  const popularItemMap = new Map<string, { namePl: string; nameEn: string; imageUrl: string | null; qty: number }>();
  todayOrderItemsData.forEach(item => {
    const orders = item.orders;
    if (orders && orders.status === 'completed' && orders.payment_status === 'paid') {
      const itemId = item.menu_item_id;
      if (!itemId) return;
      const existing = popularItemMap.get(itemId);
      const qty = item.quantity || 0;
      if (existing) {
        existing.qty += qty;
      } else {
        popularItemMap.set(itemId, {
          imageUrl: item.menu_items?.image_url || null,
          namePl: item.item_name_pl || 'Nieznany produkt',
          nameEn: item.item_name_en || 'Unknown Item',
          qty
        });
      }
    }
  });

  let mostPopularItem: DashboardData['mostPopularItem'] = null;
  let maxQty = 0;

  for (const val of popularItemMap.values()) {
    if (val.qty > maxQty) {
      maxQty = val.qty;
      mostPopularItem = {
        namePl: val.namePl,
        nameEn: val.nameEn,
        imageUrl: val.imageUrl,
        orderCount: val.qty
      };
    }
  }

  // Calculate opening status
  const { dayOfWeek, timeString } = getWarsawDateDetails();
  const serviceHours = (serviceHoursRes.data || []) as any[];
  const opStatus = opStatusRes.data as any;
  const holiday = holidayRes.data as any;
  
  let isOpen = false;
  let todayOpenTime: string | null = null;
  let todayCloseTime: string | null = null;
  let openedSinceMinutes: number | null = null;

  let opStatusDineInOpen = true;
  if (opStatus && opStatus.dine_in_status === 'closed') {
    opStatusDineInOpen = false;
  }

  let holidayClosed = false;
  let customOpen: string | null = null;
  let customClose: string | null = null;
  if (holiday) {
    const affected = holiday.affected_service === 'all' || holiday.affected_service === 'dine_in';
    if (affected) {
      if (holiday.is_closed) {
        holidayClosed = true;
      } else if (holiday.custom_open_time && holiday.custom_close_time) {
        customOpen = holiday.custom_open_time.slice(0, 5);
        customClose = holiday.custom_close_time.slice(0, 5);
      }
    }
  }

  if (!opStatusDineInOpen || holidayClosed) {
    isOpen = false;
  } else if (customOpen && customClose) {
    isOpen = isTimeBetween(timeString, customOpen, customClose);
    todayOpenTime = customOpen;
    todayCloseTime = customClose;
  } else {
    // Normal hours
    const slots = serviceHours.filter(h => h.service_type === 'dine_in' && h.day_of_week === dayOfWeek && !h.is_closed);
    if (slots.length > 0) {
      slots.sort((a, b) => a.slot_number - b.slot_number);
      todayOpenTime = slots[0].open_time.slice(0, 5);
      todayCloseTime = slots[slots.length - 1].close_time.slice(0, 5);
      isOpen = slots.some(s => isTimeBetween(timeString, s.open_time, s.close_time));
    }
  }

  if (isOpen && todayOpenTime) {
    const [openH, openM] = todayOpenTime.split(':').map(Number);
    const [currH, currM] = timeString.slice(0, 5).split(':').map(Number);
    
    const openMinutes = openH * 60 + openM;
    const currMinutes = currH * 60 + currM;
    if (currMinutes >= openMinutes) {
      openedSinceMinutes = currMinutes - openMinutes;
    } else {
      openedSinceMinutes = (24 * 60 - openMinutes) + currMinutes;
    }
  }

  // Calculate Sales Trend (Last 7 days) using integer grosz
  const salesTrendGrosz = new Map<string, { date: string; grosz: number; orders: number }>();
  last7DaysStrings.forEach(dStr => {
    salesTrendGrosz.set(dStr, { date: dStr, grosz: 0, orders: 0 });
  });

  const seenTrendIds = new Set<string>();
  trendOrdersData.forEach(o => {
    if (o.id) {
      if (seenTrendIds.has(o.id)) return;
      seenTrendIds.add(o.id);
    }
    if (o.status === 'completed' && o.payment_status === 'paid') {
      const orderDateStr = getWarsawDateStr(o.created_at);
      const point = salesTrendGrosz.get(orderDateStr);
      if (point) {
        point.grosz += toGrosz(o.total_amount);
        point.orders += 1;
      }
    }
  });

  const salesTrend = Array.from(salesTrendGrosz.values()).map((d) => ({
    date: d.date,
    revenue: fromGrosz(d.grosz),
    orders: d.orders,
  }));

  const avgOrderValue =
    todayPaidCompletedCount > 0 ? fromGrosz(Math.round(completedPaidSummary.grosz.paidRevenue / todayPaidCompletedCount)) : 0;
  const avgPrepTimeMinutes = totalPrepTimeCount > 0 ? totalPrepTimeSum / totalPrepTimeCount : 0;

  // Process Recent Activity (Combine last 10 order, reservation, and admin events)
  const combinedActivities: any[] = [];

  const orderEvents = orderStatusEvents.data || [];
  orderEvents.forEach(evt => {
    combinedActivities.push({
      id: evt.id,
      type: 'order_status',
      newStatus: evt.new_status,
      timestamp: evt.created_at,
      customerName: [(evt.orders as any)?.reference_code,(evt.orders as any)?.customer_name || 'Klient'].filter(Boolean).join(' · ')
    });
  });

  const resEvents = resStatusEvents.data || [];
  resEvents.forEach(evt => {
    combinedActivities.push({
      id: evt.id,
      type: 'reservation_status',
      newStatus: evt.new_status,
      timestamp: evt.created_at,
      customerName: [(evt.reservations as any)?.reference_code,(evt.reservations as any)?.customer_name || 'Klient'].filter(Boolean).join(' · ')
    });
  });

  const adminLogs = adminActivityLogs.data || [];
  adminLogs.forEach(evt => {
    combinedActivities.push({
      id: evt.id,
      type: 'admin_action',
      action: evt.action,
      timestamp: evt.created_at,
      adminName: (evt.profiles as any)?.full_name || 'Admin'
    });
  });

  combinedActivities.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  const slicedActivities = combinedActivities.slice(0, 10);

  const recentActivity = slicedActivities.map(evt => {
    let title = '';
    let subtitle = '';
    let icon = '';

    if (evt.type === 'order_status') {
      title = evt.newStatus;
      subtitle = evt.customerName;
      icon = getOrderIconKey(evt.newStatus);
    } else if (evt.type === 'reservation_status') {
      title = evt.newStatus;
      subtitle = evt.customerName;
      icon = getReservationIconKey(evt.newStatus);
    } else {
      title = evt.adminName;
      subtitle = evt.action;
      icon = 'admin_action';
    }

    return {
      id: evt.id,
      type: evt.type as 'order_status' | 'reservation_status' | 'admin_action',
      title,
      subtitle,
      timestamp: evt.timestamp,
      icon
    };
  });

  const formattedUpcoming = upcomingResData.map((res: any) => {
    const timeParts = new Date(res.reservation_start_at).toLocaleTimeString('pl-PL', {
      timeZone: 'Europe/Warsaw',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    return {
      id: res.id,
      time: timeParts,
      customerName: res.reference_code+' · '+res.customer_name,
      guestsCount: res.guests_count || 0,
      customerPhone: res.customer_phone,
      tableNumber: res.dining_tables?.table_number ?? null
    };
  });

  return {
    pendingReservations: pendingRes.count || 0,
    todayReservations: todayResCount.count || 0,
    activeOrders: activeOrd.count || 0,
    kdsQueue: kdsQueueCount.count || 0,

    todayRevenue,
    yesterdayRevenue,
    deliveryCount,
    takeawayCount,
    dineInCount,
    totalOrdersToday: deliveryCount + takeawayCount + dineInCount,
    paidCashRevenue: completedPaidSummary.paidCashTotal,
    paidCardRevenue: completedPaidSummary.paidCardTotal,
    paidOnlineRevenue: completedPaidSummary.paidOnlineTotal,
    unpaidOrdersCount: todayFinancialSummary.unpaidCount,
    unpaidRevenue: todayFinancialSummary.unpaidRevenue,
    mostPopularItem,
    openingStatus: {
      isOpen,
      todayOpenTime,
      todayCloseTime,
      openedSinceMinutes
    },
    salesTrend,
    avgOrderValue,
    avgPrepTimeMinutes,
    recentActivity,
    upcomingReservations: formattedUpcoming
  };
}
