export type WaiterOrderItem = {
  id: string;
  item_name_pl: string;
  item_name_en: string;
  quantity: number;
  unit_price: number;
  customer_notes: string | null;
};

export type WaiterOrder = {
  id: string;
  reference_code: string;
  status: string;
  payment_status: string;
  payment_method: string;
  total_amount: number;
  created_at: string;
  approved_at: string | null;
  preparing_at: string | null;
  ready_at: string | null;
  completed_at: string | null;
  customer_notes: string | null;
  table_id: string | null;
  table_session_id: string | null;
  items: WaiterOrderItem[];
};

export type WaiterCallDetails = {
  shares?: number[];
  units?: { seat: number; en: string; pl: string }[];
  total?: number;
};

export type WaiterCall = {
  id: string;
  kind: 'waiter' | 'water' | 'bill' | 'feedback';
  state: string;
  created: string;
  details: WaiterCallDetails;
};

export type WaiterTableRow = {
  id: string;
  number: number;
  section: string;
  capacity: number;
  is_active: boolean;
  session: string | null;
  guestName: string | null;
  started: string | null;
  state: 'disabled' | 'payment' | 'occupied' | 'reserved' | 'free';
  reserved: boolean;
  calls: WaiterCall[];
  orders: WaiterOrder[];
  readyOrders: WaiterOrder[];
  preparingCount: number;
  approvedCount: number;
  servedCount: number;
  unfinishedCount: number;
  totalOrderedGrosz: number;
  paidGrosz: number;
  balanceDueGrosz: number;
  unpaidOrderIds: string[];
};

export type ReadyPassTicket = {
  orderId: string;
  referenceCode: string;
  tableId: string;
  tableNumber: number;
  sessionId: string | null;
  guestFirstName: string;
  readyAt: string;
  customerNotes: string | null;
  items: WaiterOrderItem[];
  totalAmountGrosz: number;
  paymentStatus: string;
};

export function formatFirstName(name: string | null | undefined, fallback = 'Guest'): string {
  const cleaned = typeof name === 'string' ? name.trim() : '';
  if (!cleaned) return fallback;
  return (cleaned.split(/\s+/)[0] || fallback).slice(0, 40);
}

export function buildWaiterTableRow(params: {
  table: {
    id: string;
    table_number: number;
    section?: string | null;
    capacity?: number | null;
    is_active: boolean;
  };
  session: {
    id: string;
    customer_name?: string | null;
    started_at?: string | null;
  } | null;
  sessionOrders: ReadonlyArray<WaiterOrder>;
  reserved: boolean;
  calls: ReadonlyArray<WaiterCall>;
  computeState: (
    active: boolean,
    reserved: boolean,
    bill: boolean,
    enabled: boolean
  ) => 'disabled' | 'payment' | 'occupied' | 'reserved' | 'free';
}): WaiterTableRow {
  const { table, session, sessionOrders, reserved, calls, computeState } = params;

  const activeOrders = [...sessionOrders]
    .filter((o) => !['cancelled', 'rejected'].includes(o.status))
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));

  let totalOrderedGrosz = 0;
  let paidGrosz = 0;
  let approvedCount = 0;
  let preparingCount = 0;
  let servedCount = 0;
  let unfinishedCount = 0;
  const readyOrders: WaiterOrder[] = [];
  const unpaidOrderIds: string[] = [];

  for (const order of activeOrders) {
    const orderGrosz = Math.round(Number(order.total_amount || 0) * 100);
    totalOrderedGrosz += orderGrosz;
    if (order.payment_status === 'paid') {
      paidGrosz += orderGrosz;
    } else {
      unpaidOrderIds.push(order.id);
    }

    if (order.status === 'pending' || order.status === 'approved') {
      approvedCount += 1;
      unfinishedCount += 1;
    } else if (order.status === 'preparing') {
      preparingCount += 1;
      unfinishedCount += 1;
    } else if (order.status === 'ready_for_pickup') {
      readyOrders.push(order);
    } else if (order.status === 'completed' || order.status === 'delivered') {
      servedCount += 1;
    }
  }

  unpaidOrderIds.sort();

  const sortedCalls = [...calls].sort((a, b) => a.created.localeCompare(b.created));
  const hasBillCall = sortedCalls.some((c) => c.kind === 'bill');

  return {
    id: table.id,
    number: table.table_number,
    section: table.section || 'Main Room',
    capacity: Number(table.capacity ?? 2),
    is_active: Boolean(table.is_active),
    session: session ? session.id : null,
    guestName: session?.customer_name ? formatFirstName(session.customer_name) : null,
    started: session?.started_at ?? null,
    state: computeState(Boolean(session), reserved, hasBillCall, Boolean(table.is_active)),
    reserved,
    calls: sortedCalls,
    orders: activeOrders,
    readyOrders,
    preparingCount,
    approvedCount,
    servedCount,
    unfinishedCount,
    totalOrderedGrosz,
    paidGrosz,
    balanceDueGrosz: Math.max(0, totalOrderedGrosz - paidGrosz),
    unpaidOrderIds,
  };
}

export function extractReadyPassTickets(rows: ReadonlyArray<WaiterTableRow>): ReadyPassTicket[] {
  const tickets: ReadyPassTicket[] = [];
  for (const row of rows) {
    for (const order of row.readyOrders) {
      tickets.push({
        orderId: order.id,
        referenceCode: order.reference_code,
        tableId: row.id,
        tableNumber: row.number,
        sessionId: row.session,
        guestFirstName: row.guestName || 'Guest',
        readyAt: order.ready_at || order.created_at,
        customerNotes: order.customer_notes,
        items: order.items,
        totalAmountGrosz: Math.round(Number(order.total_amount || 0) * 100),
        paymentStatus: order.payment_status,
      });
    }
  }
  return tickets.sort((a, b) => Date.parse(a.readyAt) - Date.parse(b.readyAt));
}

export function canSettleWaiterTable(row: Pick<WaiterTableRow, 'session' | 'unfinishedCount'>): boolean {
  return Boolean(row.session) && row.unfinishedCount === 0;
}
