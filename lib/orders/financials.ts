export type PaymentChannel = 'cash' | 'card' | 'online';
export type OrderTypeChannel = 'delivery' | 'takeaway' | 'dine_in';

export interface FinancialOrderInput {
  id?: string;
  status?: string | null;
  order_type?: string | null;
  pos_cash?: number|string|null;
  pos_card?: number|string|null;
  payment_method?: string | null;
  payment_status?: string | null;
  total_amount?: number | string | null;
  items_subtotal?: number | string | null;
  packaging_total?: number | string | null;
  delivery_fee?: number | string | null;
  other_charges_total?: number | string | null;
  discount_total?: number | string | null;
}

const VOID_STATUSES = new Set(['cancelled', 'rejected']);
const ONLINE_PAYMENT_METHODS = new Set([
  'online',
  'online_payment',
  'blik',
  'przelewy24',
  'p24',
  'stripe',
  'payu',
]);

export function toGrosz(amount: number | string | null | undefined): number {
  const numeric = typeof amount === 'number' ? amount : Number(amount ?? 0);
  if (!Number.isFinite(numeric)) return 0;
  return Math.round(numeric * 100);
}

export function fromGrosz(grosz: number): number {
  if (!Number.isFinite(grosz)) return 0;
  return Number((Math.round(grosz) / 100).toFixed(2));
}

export function isVoidOrderStatus(status: string | null | undefined): boolean {
  return typeof status === 'string' && VOID_STATUSES.has(status);
}

export function isCompletedOrderStatus(status: string | null | undefined): boolean {
  return status === 'completed';
}

export function isOrderPaid(paymentStatus: string | null | undefined): boolean {
  return paymentStatus === 'paid';
}

/**
 * Classifies restaurant payment methods into Cash, Card, or genuine Online payments.
 * Pay-on-delivery, pay-on-pickup, and pay-at-table cash/card methods are NEVER classified as Online.
 */
export function classifyPaymentChannel(paymentMethod: string | null | undefined): PaymentChannel {
  const normalized = (paymentMethod || '').trim().toLowerCase();

  if (
    normalized === 'cash' ||
    normalized === 'cash_on_delivery' ||
    normalized === 'cash_on_pickup' ||
    normalized === 'cash_at_table'
  ) {
    return 'cash';
  }

  if (
    normalized === 'card' ||
    normalized === 'card_on_delivery' ||
    normalized === 'card_on_pickup' ||
    normalized === 'card_at_table'
  ) {
    return 'card';
  }

  if (ONLINE_PAYMENT_METHODS.has(normalized)) {
    return 'online';
  }

  // Fallback safely for any unknown offline/cash label rather than inflating online revenue.
  return normalized.includes('card') ? 'card' : 'cash';
}

export function isPayOnCollectionMethod(paymentMethod: string | null | undefined): boolean {
  const normalized = (paymentMethod || '').trim().toLowerCase();
  return (
    normalized === 'cash_on_delivery' ||
    normalized === 'card_on_delivery' ||
    normalized === 'cash_on_pickup' ||
    normalized === 'card_on_pickup' ||
    normalized === 'cash_at_table' ||
    normalized === 'card_at_table'
  );
}

export function normalizeOrderTypeChannel(orderType: string | null | undefined): OrderTypeChannel {
  if (orderType === 'takeaway') return 'takeaway';
  if (orderType === 'dine_in') return 'dine_in';
  return 'delivery';
}

export interface FinancialSummary {
  totalOrdersCount: number;
  activeOrdersCount: number;
  completedCount: number;
  pendingCount: number;
  inProgressCount: number;
  cancelledCount: number;
  rejectedCount: number;
  paidCount: number;
  unpaidCount: number;
  // Monetary values in PLN (computed cleanly via integer grosz)
  totalRevenue: number;
  completedRevenue: number;
  paidRevenue: number;
  unpaidRevenue: number;
  avgOrderValue: number;
  cashTotal: number;
  cardTotal: number;
  onlineTotal: number;
  paidCashTotal: number;
  paidCardTotal: number;
  paidOnlineTotal: number;
  deliveryRevenue: number;
  takeawayRevenue: number;
  dineInRevenue: number;
  deliveryCount: number;
  takeawayCount: number;
  dineInCount: number;
  itemsSubtotalTotal: number;
  deliveryFeeTotal: number;
  packagingFeeTotal: number;
  discountTotal: number;
  // Grosz internals for exact aggregation
  grosz: {
    totalRevenue: number;
    completedRevenue: number;
    paidRevenue: number;
    unpaidRevenue: number;
    cashTotal: number;
    cardTotal: number;
    onlineTotal: number;
  };
}

export function summarizeFinancialOrders(orders: FinancialOrderInput[]): FinancialSummary {
  const seenIds = new Set<string>();
  let totalOrdersCount = 0;
  let activeOrdersCount = 0;
  let completedCount = 0;
  let pendingCount = 0;
  let inProgressCount = 0;
  let cancelledCount = 0;
  let rejectedCount = 0;
  let paidCount = 0;
  let unpaidCount = 0;

  let totalRevenueGrosz = 0;
  let completedRevenueGrosz = 0;
  let paidRevenueGrosz = 0;
  let unpaidRevenueGrosz = 0;

  let cashTotalGrosz = 0;
  let cardTotalGrosz = 0;
  let onlineTotalGrosz = 0;
  let paidCashTotalGrosz = 0;
  let paidCardTotalGrosz = 0;
  let paidOnlineTotalGrosz = 0;

  let deliveryRevenueGrosz = 0;
  let takeawayRevenueGrosz = 0;
  let dineInRevenueGrosz = 0;
  let deliveryCount = 0;
  let takeawayCount = 0;
  let dineInCount = 0;

  let itemsSubtotalGrosz = 0;
  let deliveryFeeGrosz = 0;
  let packagingFeeGrosz = 0;
  let discountTotalGrosz = 0;

  for (const order of orders) {
    if (order.id) {
      if (seenIds.has(order.id)) continue;
      seenIds.add(order.id);
    }

    totalOrdersCount += 1;
    const status = order.status || '';

    if (status === 'cancelled') {
      cancelledCount += 1;
      continue;
    }
    if (status === 'rejected') {
      rejectedCount += 1;
      continue;
    }

    activeOrdersCount += 1;
    if (status === 'pending') pendingCount += 1;
    else if (status === 'completed') completedCount += 1;
    else inProgressCount += 1;

    const amountGrosz = toGrosz(order.total_amount);
    const itemsGrosz = toGrosz(order.items_subtotal);
    const deliveryGrosz = toGrosz(order.delivery_fee);
    const packagingGrosz = toGrosz(order.packaging_total);
    const discountGrosz = toGrosz(order.discount_total);

    totalRevenueGrosz += amountGrosz;
    itemsSubtotalGrosz += itemsGrosz;
    deliveryFeeGrosz += deliveryGrosz;
    packagingFeeGrosz += packagingGrosz;
    discountTotalGrosz += discountGrosz;

    if (status === 'completed') {
      completedRevenueGrosz += amountGrosz;
    }

    const paid = isOrderPaid(order.payment_status);
    const channel = classifyPaymentChannel(order.payment_method);

    if (paid) {
      paidCount += 1;
      paidRevenueGrosz += amountGrosz;
    } else {
      unpaidCount += 1;
      unpaidRevenueGrosz += amountGrosz;
    }

    if (order.pos_cash != null && order.pos_card != null) {
      const cash=toGrosz(order.pos_cash), card=toGrosz(order.pos_card);
      cashTotalGrosz+=cash;
      cardTotalGrosz+=card;
      if(paid){paidCashTotalGrosz+=cash; paidCardTotalGrosz+=card;}
    } else if (channel === 'cash') {
      cashTotalGrosz += amountGrosz;
      if (paid) paidCashTotalGrosz += amountGrosz;
    } else if (channel === 'card') {
      cardTotalGrosz += amountGrosz;
      if (paid) paidCardTotalGrosz += amountGrosz;
    } else {
      // Online channel counts genuinely online payment methods
      onlineTotalGrosz += amountGrosz;
      if (paid) paidOnlineTotalGrosz += amountGrosz;
    }

    const orderType = normalizeOrderTypeChannel(order.order_type);
    if (orderType === 'delivery') {
      deliveryCount += 1;
      deliveryRevenueGrosz += amountGrosz;
    } else if (orderType === 'takeaway') {
      takeawayCount += 1;
      takeawayRevenueGrosz += amountGrosz;
    } else {
      dineInCount += 1;
      dineInRevenueGrosz += amountGrosz;
    }
  }

  return {
    totalOrdersCount,
    activeOrdersCount,
    completedCount,
    pendingCount,
    inProgressCount,
    cancelledCount,
    rejectedCount,
    paidCount,
    unpaidCount,
    totalRevenue: fromGrosz(totalRevenueGrosz),
    completedRevenue: fromGrosz(completedRevenueGrosz),
    paidRevenue: fromGrosz(paidRevenueGrosz),
    unpaidRevenue: fromGrosz(unpaidRevenueGrosz),
    avgOrderValue: activeOrdersCount > 0 ? fromGrosz(Math.round(totalRevenueGrosz / activeOrdersCount)) : 0,
    cashTotal: fromGrosz(cashTotalGrosz),
    cardTotal: fromGrosz(cardTotalGrosz),
    onlineTotal: fromGrosz(onlineTotalGrosz),
    paidCashTotal: fromGrosz(paidCashTotalGrosz),
    paidCardTotal: fromGrosz(paidCardTotalGrosz),
    paidOnlineTotal: fromGrosz(paidOnlineTotalGrosz),
    deliveryRevenue: fromGrosz(deliveryRevenueGrosz),
    takeawayRevenue: fromGrosz(takeawayRevenueGrosz),
    dineInRevenue: fromGrosz(dineInRevenueGrosz),
    deliveryCount,
    takeawayCount,
    dineInCount,
    itemsSubtotalTotal: fromGrosz(itemsSubtotalGrosz),
    deliveryFeeTotal: fromGrosz(deliveryFeeGrosz),
    packagingFeeTotal: fromGrosz(packagingFeeGrosz),
    discountTotal: fromGrosz(discountTotalGrosz),
    grosz: {
      totalRevenue: totalRevenueGrosz,
      completedRevenue: completedRevenueGrosz,
      paidRevenue: paidRevenueGrosz,
      unpaidRevenue: unpaidRevenueGrosz,
      cashTotal: cashTotalGrosz,
      cardTotal: cardTotalGrosz,
      onlineTotal: onlineTotalGrosz,
    },
  };
}
