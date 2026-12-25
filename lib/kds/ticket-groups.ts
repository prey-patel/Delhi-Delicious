export type KdsOrderItem = {
  id: string;
  order_id: string;
  item_name_pl: string;
  item_name_en: string;
  quantity: number;
  customer_notes: string | null;
  kitchen_notes: string | null;
  allergens_snapshot: string[];
  spice_level_snapshot: number;
};

export type KdsOrder = {
  reference_code: string;
  id: string;
  status: string;
  order_type: 'delivery' | 'takeaway' | 'dine_in';
  customer_first_name: string;
  customer_notes: string | null;
  estimated_time: string | null;
  payment_method: string;
  created_at: string;
  approved_at: string | null;
  preparing_at: string | null;
  ready_at: string | null;
  dispatched_at: string | null;
  items: KdsOrderItem[];
  table_number?: number | null;
  table_session_id?: string | null;
};

export type KdsLane = 'all' | 'new' | 'preparing';

export type KdsTicketGroup = {
  groupKey: string;
  isGroupedSession: boolean;
  tableSessionId: string | null;
  tableNumber: number | null;
  orderType: 'delivery' | 'takeaway' | 'dine_in';
  customerFirstName: string;
  rounds: KdsOrder[];
  activeRounds: KdsOrder[];
  servedRounds: KdsOrder[];
  hasNew: boolean;
  hasPreparing: boolean;
  earliestActiveMs: number;
};

export function isActiveKitchenStatus(status: string): boolean {
  return status === 'approved' || status === 'preparing';
}

export function isServedKitchenStatus(status: string): boolean {
  return status === 'ready_for_pickup' || status === 'completed';
}

function getOrderTimestampMs(order: KdsOrder): number {
  const raw = order.approved_at || order.created_at;
  const parsed = raw ? Date.parse(raw) : 0;
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Groups dine-in rounds sharing an active `table_session_id` into one unified
 * KDS card sorted chronologically (served rounds on top, new add-ons below).
 * Delivery and takeaway tickets always remain individual cards.
 */
export function groupKitchenTickets(
  orders: ReadonlyArray<KdsOrder>,
  groupByTable = true
): KdsTicketGroup[] {
  const buckets = new Map<string, KdsOrder[]>();

  for (const order of orders) {
    const canGroupSession =
      groupByTable && order.order_type === 'dine_in' && Boolean(order.table_session_id);
    const key = canGroupSession ? `session:${order.table_session_id}` : `order:${order.id}`;
    const list = buckets.get(key);
    if (list) {
      list.push(order);
    } else {
      buckets.set(key, [order]);
    }
  }

  const groups: KdsTicketGroup[] = [];

  for (const [groupKey, rawRounds] of buckets.entries()) {
    const seenIds = new Set<string>();
    const rounds = [...rawRounds]
      .filter((r) => {
        if (seenIds.has(r.id)) return false;
        seenIds.add(r.id);
        return true;
      })
      .sort((a, b) => {
        const ta = Date.parse(a.created_at || a.approved_at || '') || 0;
        const tb = Date.parse(b.created_at || b.approved_at || '') || 0;
        return ta - tb;
      });

    const activeRounds = rounds.filter((r) => isActiveKitchenStatus(r.status));
    // Only display cards on KDS while the table/order still has active work for the kitchen.
    if (activeRounds.length === 0) continue;

    const servedRounds = rounds.filter((r) => isServedKitchenStatus(r.status));
    const head = rounds[0];
    const earliestActiveMs = activeRounds.reduce(
      (min, r) => Math.min(min, getOrderTimestampMs(r)),
      Infinity
    );

    groups.push({
      groupKey,
      isGroupedSession:
        groupByTable && head.order_type === 'dine_in' && Boolean(head.table_session_id),
      tableSessionId: head.table_session_id ?? null,
      tableNumber:
        rounds.find((r) => typeof r.table_number === 'number')?.table_number ??
        head.table_number ??
        null,
      orderType: head.order_type,
      customerFirstName:
        activeRounds.find((r) => r.customer_first_name)?.customer_first_name ||
        head.customer_first_name ||
        '',
      rounds,
      activeRounds,
      servedRounds,
      hasNew: activeRounds.some((r) => r.status === 'approved'),
      hasPreparing: activeRounds.some((r) => r.status === 'preparing'),
      earliestActiveMs: Number.isFinite(earliestActiveMs) ? earliestActiveMs : 0,
    });
  }

  return groups.sort((a, b) => a.earliestActiveMs - b.earliestActiveMs);
}

export function filterKitchenTicketGroups(
  groups: ReadonlyArray<KdsTicketGroup>,
  lane: KdsLane
): KdsTicketGroup[] {
  if (lane === 'new') return groups.filter((g) => g.hasNew);
  if (lane === 'preparing') return groups.filter((g) => g.hasPreparing);
  return [...groups];
}
