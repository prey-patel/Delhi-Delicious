import {fullQueue} from '@/lib/push/snapshot';
import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { addDaysWarsaw, getWarsawDateStr } from "@/lib/time/warsaw";
import {
  classifyPaymentChannel,
  fromGrosz,
  isVoidOrderStatus,
  normalizeOrderTypeChannel,
  toGrosz,
} from "@/lib/orders/financials";

export interface AnalyticsKPIs {
  revenue: number;
  subtotal: number;
  deliveryFees: number;
  packagingFees: number;
  discounts: number;
  ordersCount: number;
  aov: number;
  activeOrdersCount: number;
  unpaidRevenue?: number;
  unpaidCount?: number;
  cashRevenue?: number;
  cardRevenue?: number;
  onlineRevenue?: number;
  reservationsCount: number;
  guestsCount: number;
}

export interface DailyTrendPoint {
  date: string; // YYYY-MM-DD
  revenue: number;
  ordersCount: number;
  reservationsCount: number;
  guestsCount: number;
}

export interface PopularItem {
  id: string;
  nameEn: string;
  namePl: string;
  quantity: number;
  revenue: number;
  categoryNameEn: string;
  categoryNamePl: string;
}

export interface CategoryBreakdown {
  id: string;
  nameEn: string;
  namePl: string;
  revenue: number;
  quantity: number;
}

export interface OrderTypeSplit {
  type: "delivery" | "takeaway" | "dine_in";
  count: number;
  revenue: number;
}

export interface ReservationSourceSplit {
  source: string;
  count: number;
}

export interface ReservationStatusSplit {
  status: string;
  count: number;
}

export interface AnalyticsData {
  kpis: AnalyticsKPIs;
  dailyTrend: DailyTrendPoint[];
  popularItems: PopularItem[];
  categoryBreakdown: CategoryBreakdown[];
  orderTypes: OrderTypeSplit[];
  reservationSources: ReservationSourceSplit[];
  reservationStatuses: ReservationStatusSplit[];
}

export async function fetchAnalyticsRawData(
  startDateUtc: string,
  endDateUtc: string,
  startDateStrOrLocal: string | Date,
  endDateStrOrLocal: string | Date
): Promise<AnalyticsData> {
  const adminClient = createAdminClient();
  const startDateStr =
    typeof startDateStrOrLocal === "string"
      ? startDateStrOrLocal
      : getWarsawDateStr(startDateStrOrLocal);
  const endDateStr =
    typeof endDateStrOrLocal === "string"
      ? endDateStrOrLocal
      : getWarsawDateStr(endDateStrOrLocal);

  // 1. Fetch orders in parallel with reservations, items, and categories metadata (explicit columns only)
  const [ordersRes, reservationsRes, orderItemsRes, menuItemsRes, categoriesRes] = await Promise.all([
    fullQueue((from,to)=>adminClient
      .from("orders")
      .select(
        "id, status, payment_status, payment_method, pos_cash, pos_card, order_type, total_amount, items_subtotal, delivery_fee, packaging_total, discount_total, created_at",{count:"exact"})
      .gte("created_at", startDateUtc)
      .lte("created_at", endDateUtc).order("id").range(from,to)).then(data=>({data,error:null})),
    adminClient
      .from("reservations")
      .select("id, status, source, guests_count, reservation_start_at")
      .gte("reservation_start_at", startDateUtc)
      .lte("reservation_start_at", endDateUtc),
    fullQueue((from,to)=>adminClient
      .from("order_items")
      .select(`
        id,
        order_id,
        menu_item_id,
        item_name_en,
        item_name_pl,
        unit_price,
        quantity,
        line_total,
        orders!inner (
          status,
          payment_status,
          created_at
        )
      `,{count:"exact"})
      .gte("orders.created_at", startDateUtc)
      .lte("orders.created_at", endDateUtc).order("id").range(from,to)).then(data=>({data,error:null})),
    adminClient.from("menu_items").select("id, category_id, name_en, name_pl"),
    adminClient.from("categories").select("id, name_en, name_pl"),
  ]);

  if (ordersRes.error) throw ordersRes.error;
  if (reservationsRes.error) throw reservationsRes.error;
  if (orderItemsRes.error) throw orderItemsRes.error;

  const orders = ordersRes.data || [];
  const reservations = reservationsRes.data || [];
  const orderItems = (orderItemsRes.data as any[]) || [];

  const menuItemsMap = new Map(
    (menuItemsRes.data || []).map((item) => [item.id, item])
  );
  const categoriesMap = new Map(
    (categoriesRes.data || []).map((cat) => [cat.id, cat])
  );

  // 2. Generate complete daily list in Europe/Warsaw without DST/local drift
  const trendMap = new Map<string, DailyTrendPoint>();
  const trendGroszMap = new Map<string, number>();
  let cursorDate = startDateStr;
  for (let i = 0; i <= 370 && cursorDate <= endDateStr; i++) {
    trendMap.set(cursorDate, {
      date: cursorDate,
      revenue: 0,
      ordersCount: 0,
      reservationsCount: 0,
      guestsCount: 0,
    });
    trendGroszMap.set(cursorDate, 0);
    cursorDate = addDaysWarsaw(cursorDate, 1);
  }

  // 3. Process Orders for KPIs and Daily Trend using integer grosz & deduplication
  let completedPaidRevenueGrosz = 0;
  let completedPaidSubtotalGrosz = 0;
  let completedPaidDeliveryGrosz = 0;
  let completedPaidPackagingGrosz = 0;
  let completedPaidDiscountsGrosz = 0;
  let unpaidRevenueGrosz = 0;
  let cashRevenueGrosz = 0;
  let cardRevenueGrosz = 0;
  let onlineRevenueGrosz = 0;
  let completedPaidCount = 0;
  let unpaidCount = 0;
  let activeCount = 0;

  const activeStatuses = new Set([
    "pending",
    "approved",
    "preparing",
    "ready_for_pickup",
    "out_for_delivery",
  ]);
  const seenOrderIds = new Set<string>();

  for (const o of orders) {
    if (o.id) {
      if (seenOrderIds.has(o.id)) continue;
      seenOrderIds.add(o.id);
    }

    const orderDateStr = getWarsawDateStr(o.created_at);

    if (activeStatuses.has(o.status)) {
      activeCount++;
    }

    if (isVoidOrderStatus(o.status)) {
      continue;
    }

    const amountGrosz = toGrosz(o.total_amount);

    if (o.status === "completed" && o.payment_status !== "paid") {
      unpaidCount++;
      unpaidRevenueGrosz += amountGrosz;
    }

    if (o.status === "completed" && o.payment_status === "paid") {
      completedPaidCount++;
      completedPaidRevenueGrosz += amountGrosz;
      completedPaidSubtotalGrosz += toGrosz(o.items_subtotal);
      completedPaidDeliveryGrosz += toGrosz(o.delivery_fee);
      completedPaidPackagingGrosz += toGrosz(o.packaging_total);
      completedPaidDiscountsGrosz += toGrosz(o.discount_total);

      const channel = classifyPaymentChannel(o.payment_method);
      if (o.pos_cash != null && o.pos_card != null) {
        cashRevenueGrosz += toGrosz(o.pos_cash);
        cardRevenueGrosz += toGrosz(o.pos_card);
      } else if (channel === "cash") cashRevenueGrosz += amountGrosz;
      else if (channel === "card") cardRevenueGrosz += amountGrosz;
      else onlineRevenueGrosz += amountGrosz;

      const point = trendMap.get(orderDateStr);
      if (point) {
        trendGroszMap.set(orderDateStr, (trendGroszMap.get(orderDateStr) || 0) + amountGrosz);
        point.ordersCount += 1;
      }
    }
  }

  for (const [dateStr, point] of trendMap.entries()) {
    point.revenue = fromGrosz(trendGroszMap.get(dateStr) || 0);
  }

  // 4. Process Reservations for KPIs and Daily Trend
  const totalReservations = reservations.length;
  let totalGuests = 0;

  reservations.forEach((r) => {
    const resDateStr = getWarsawDateStr(r.reservation_start_at);

    const isCancelledOrRejected = ["cancelled", "rejected"].includes(r.status);
    if (!isCancelledOrRejected) {
      totalGuests += r.guests_count || 0;
    }

    const point = trendMap.get(resDateStr);
    if (point) {
      point.reservationsCount += 1;
      if (!isCancelledOrRejected) {
        point.guestsCount += r.guests_count || 0;
      }
    }
  });

  // 5. Popular Items & Category performance calculations (from completed & paid orders only)
  const itemsBreakdownMap = new Map<string, { qty: number; revGrosz: number; item: any }>();
  const catBreakdownMap = new Map<string, { qty: number; revGrosz: number; cat: any }>();

  orderItems.forEach((oi) => {
    const ord = oi.orders;
    if (ord && ord.status === "completed" && ord.payment_status === "paid") {
      const existingItem = itemsBreakdownMap.get(oi.menu_item_id);
      const qty = Number(oi.quantity || 0);
      const revGrosz = toGrosz(oi.line_total);

      if (existingItem) {
        existingItem.qty += qty;
        existingItem.revGrosz += revGrosz;
      } else {
        itemsBreakdownMap.set(oi.menu_item_id, {
          qty,
          revGrosz,
          item: {
            id: oi.menu_item_id,
            nameEn: oi.item_name_en,
            namePl: oi.item_name_pl,
          },
        });
      }

      const menuItem = menuItemsMap.get(oi.menu_item_id);
      if (menuItem) {
        const catId = menuItem.category_id;
        const category = categoriesMap.get(catId);
        if (category) {
          const existingCat = catBreakdownMap.get(catId);
          if (existingCat) {
            existingCat.qty += qty;
            existingCat.revGrosz += revGrosz;
          } else {
            catBreakdownMap.set(catId, {
              qty,
              revGrosz,
              cat: category,
            });
          }
        }
      }
    }
  });

  const popularItems: PopularItem[] = Array.from(itemsBreakdownMap.values())
    .map(({ qty, revGrosz, item }) => {
      const mi = menuItemsMap.get(item.id);
      const catId = mi?.category_id;
      const category = catId ? categoriesMap.get(catId) : null;
      return {
        id: item.id,
        nameEn: item.nameEn || "Unknown Item",
        namePl: item.namePl || "Nieznany produkt",
        quantity: qty,
        revenue: fromGrosz(revGrosz),
        categoryNameEn: category?.name_en || "Uncategorized",
        categoryNamePl: category?.name_pl || "Bez kategorii",
      };
    })
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);

  const categoryBreakdown: CategoryBreakdown[] = Array.from(catBreakdownMap.values())
    .map(({ qty, revGrosz, cat }) => ({
      id: cat.id,
      nameEn: cat.name_en,
      namePl: cat.name_pl,
      revenue: fromGrosz(revGrosz),
      quantity: qty,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  // 6. Order Type split including dine_in
  const typeMap = new Map<"delivery" | "takeaway" | "dine_in", { count: number; revGrosz: number }>();
  typeMap.set("delivery", { count: 0, revGrosz: 0 });
  typeMap.set("takeaway", { count: 0, revGrosz: 0 });
  typeMap.set("dine_in", { count: 0, revGrosz: 0 });

  seenOrderIds.clear();
  for (const o of orders) {
    if (o.id) {
      if (seenOrderIds.has(o.id)) continue;
      seenOrderIds.add(o.id);
    }
    if (o.status === "completed" && o.payment_status === "paid") {
      const type = normalizeOrderTypeChannel(o.order_type);
      const currentVal = typeMap.get(type)!;
      currentVal.count += 1;
      currentVal.revGrosz += toGrosz(o.total_amount);
    }
  }

  const orderTypes: OrderTypeSplit[] = Array.from(typeMap.entries()).map(([type, val]) => ({
    type,
    count: val.count,
    revenue: fromGrosz(val.revGrosz),
  }));

  // 7. Reservations split by source and status
  const sourceMap = new Map<string, number>();
  const statusMap = new Map<string, number>();

  reservations.forEach((r) => {
    sourceMap.set(r.source, (sourceMap.get(r.source) || 0) + 1);
    statusMap.set(r.status, (statusMap.get(r.status) || 0) + 1);
  });

  const reservationSources: ReservationSourceSplit[] = Array.from(sourceMap.entries()).map(
    ([source, count]) => ({ source, count })
  );

  const reservationStatuses: ReservationStatusSplit[] = Array.from(statusMap.entries()).map(
    ([status, count]) => ({ status, count })
  );

  const dailyTrend = Array.from(trendMap.values());
  const aov =
    completedPaidCount > 0 ? fromGrosz(Math.round(completedPaidRevenueGrosz / completedPaidCount)) : 0;

  return {
    kpis: {
      revenue: fromGrosz(completedPaidRevenueGrosz),
      subtotal: fromGrosz(completedPaidSubtotalGrosz),
      deliveryFees: fromGrosz(completedPaidDeliveryGrosz),
      packagingFees: fromGrosz(completedPaidPackagingGrosz),
      discounts: fromGrosz(completedPaidDiscountsGrosz),
      ordersCount: completedPaidCount,
      aov,
      activeOrdersCount: activeCount,
      unpaidRevenue: fromGrosz(unpaidRevenueGrosz),
      unpaidCount,
      cashRevenue: fromGrosz(cashRevenueGrosz),
      cardRevenue: fromGrosz(cardRevenueGrosz),
      onlineRevenue: fromGrosz(onlineRevenueGrosz),
      reservationsCount: totalReservations,
      guestsCount: totalGuests,
    },
    dailyTrend,
    popularItems,
    categoryBreakdown,
    orderTypes,
    reservationSources,
    reservationStatuses,
  };
}
