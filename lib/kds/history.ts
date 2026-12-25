export type KdsHistoryDayPreset = 'today' | 'yesterday' | 'all' | string;
export type KdsHistoryOrderTypeFilter = 'all' | 'dine_in' | 'takeaway' | 'delivery';
export type KdsHistoryStatusFilter = 'all' | 'ready' | 'completed' | 'void';

export type KdsHistoryItem = {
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

export type KdsHistoryOrder = {
  id: string;
  reference_code: string;
  status: string;
  order_type: 'delivery' | 'takeaway' | 'dine_in';
  customer_first_name: string;
  customer_notes: string | null;
  created_at: string;
  approved_at: string | null;
  preparing_at: string | null;
  ready_at: string | null;
  dispatched_at: string | null;
  completed_at: string | null;
  table_number: number | null;
  table_session_id: string | null;
  items: KdsHistoryItem[];
};

export type KdsHistoryQueryFilters = {
  day: string;
  query: string;
  orderType: KdsHistoryOrderTypeFilter;
  statusFilter: KdsHistoryStatusFilter;
  page: number;
};

export const KDS_HISTORY_READY_STATUSES = ['ready_for_pickup', 'out_for_delivery'] as const;
export const KDS_HISTORY_COMPLETED_STATUSES = ['delivered', 'picked_up', 'completed'] as const;
export const KDS_HISTORY_VOID_STATUSES = ['cancelled', 'rejected'] as const;
export const KDS_HISTORY_STATUSES = [
  ...KDS_HISTORY_READY_STATUSES,
  ...KDS_HISTORY_COMPLETED_STATUSES,
  ...KDS_HISTORY_VOID_STATUSES,
] as const;

export const KDS_HISTORY_PAGE_SIZE = 24;
export const KDS_HISTORY_MAX_PAGE = 100;

export function isValidIsoDateStr(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function resolveHistoryStatuses(filter: KdsHistoryStatusFilter): string[] {
  switch (filter) {
    case 'ready':
      return [...KDS_HISTORY_READY_STATUSES];
    case 'completed':
      return [...KDS_HISTORY_COMPLETED_STATUSES];
    case 'void':
      return [...KDS_HISTORY_VOID_STATUSES];
    case 'all':
    default:
      return [...KDS_HISTORY_STATUSES];
  }
}

export type HistoryDateBounds = {
  targetDate: string;
  startUtcIso: string;
  endExclusiveUtcIso: string;
};

export function resolveHistoryDateBounds(
  dayParam: string,
  todayDateStr: string,
  addDays: (dateStr: string, days: number) => string,
  getBounds: (
    startDateStr: string,
    endDateStr: string
  ) => { startUtcIso: string; endExclusiveUtcIso: string }
): HistoryDateBounds | null {
  const trimmed = typeof dayParam === 'string' ? dayParam.trim().toLowerCase() : 'today';
  if (trimmed === 'all') return null;

  let targetDate = todayDateStr;
  if (trimmed === 'yesterday') {
    targetDate = addDays(todayDateStr, -1);
  } else if (trimmed !== 'today' && isValidIsoDateStr(trimmed)) {
    targetDate = trimmed;
  }

  const bounds = getBounds(targetDate, targetDate);
  return {
    targetDate,
    startUtcIso: bounds.startUtcIso,
    endExclusiveUtcIso: bounds.endExclusiveUtcIso,
  };
}

export function parseKdsHistoryFilters(raw: unknown): KdsHistoryQueryFilters {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const rawDay = typeof input.day === 'string' ? input.day.trim().toLowerCase() : 'today';
  const day =
    rawDay === 'today' || rawDay === 'yesterday' || rawDay === 'all' || isValidIsoDateStr(rawDay)
      ? rawDay
      : 'today';

  const query = typeof input.query === 'string' ? input.query.trim().slice(0, 64) : '';

  const rawType = typeof input.orderType === 'string' ? input.orderType.trim() : 'all';
  const orderType: KdsHistoryOrderTypeFilter =
    rawType === 'dine_in' || rawType === 'takeaway' || rawType === 'delivery' ? rawType : 'all';

  const rawStatus = typeof input.statusFilter === 'string' ? input.statusFilter.trim() : 'all';
  const statusFilter: KdsHistoryStatusFilter =
    rawStatus === 'ready' || rawStatus === 'completed' || rawStatus === 'void' ? rawStatus : 'all';

  const rawPage = Number(input.page);
  const page =
    Number.isFinite(rawPage) && rawPage >= 1
      ? Math.min(Math.floor(rawPage), KDS_HISTORY_MAX_PAGE)
      : 1;

  return { day, query, orderType, statusFilter, page };
}

export function extractCustomerFirstName(
  customerName: string | null | undefined,
  fallback = 'Guest'
): string {
  const cleaned = typeof customerName === 'string' ? customerName.trim() : '';
  if (!cleaned) return fallback;
  const firstToken = cleaned.split(/\s+/)[0] || fallback;
  return firstToken.slice(0, 40);
}

export function computePrepMinutes(
  startIso: string | null | undefined,
  endIso: string | null | undefined
): number | null {
  if (!startIso || !endIso) return null;
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return null;
  return Math.max(0, Math.round((endMs - startMs) / 60000));
}

export function normalizeHistorySearchFragment(rawQuery: string): string {
  return rawQuery
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .trim();
}

export function mapKitchenHistoryRow(o: any): KdsHistoryOrder {
  const dt = Array.isArray(o?.dining_tables) ? o.dining_tables[0] : o?.dining_tables;
  const itemsRaw = Array.isArray(o?.items) ? o.items : [];

  return {
    id: String(o?.id ?? ''),
    reference_code: String(o?.reference_code ?? ''),
    status: String(o?.status ?? ''),
    order_type:
      o?.order_type === 'delivery' || o?.order_type === 'takeaway' || o?.order_type === 'dine_in'
        ? o.order_type
        : 'takeaway',
    customer_first_name: extractCustomerFirstName(o?.customer_name, 'Guest'),
    customer_notes: typeof o?.customer_notes === 'string' ? o.customer_notes : null,
    created_at: String(o?.created_at ?? ''),
    approved_at: typeof o?.approved_at === 'string' ? o.approved_at : null,
    preparing_at: typeof o?.preparing_at === 'string' ? o.preparing_at : null,
    ready_at: typeof o?.ready_at === 'string' ? o.ready_at : null,
    dispatched_at: typeof o?.dispatched_at === 'string' ? o.dispatched_at : null,
    completed_at: typeof o?.completed_at === 'string' ? o.completed_at : null,
    table_number: typeof dt?.table_number === 'number' ? dt.table_number : null,
    table_session_id: typeof o?.table_session_id === 'string' ? o.table_session_id : null,
    items: itemsRaw.map((it: any) => ({
      id: String(it?.id ?? ''),
      order_id: String(it?.order_id ?? ''),
      item_name_pl: String(it?.item_name_pl ?? ''),
      item_name_en: String(it?.item_name_en ?? ''),
      quantity: Number(it?.quantity ?? 1),
      customer_notes: typeof it?.customer_notes === 'string' ? it.customer_notes : null,
      kitchen_notes: typeof it?.kitchen_notes === 'string' ? it.kitchen_notes : null,
      allergens_snapshot: Array.isArray(it?.allergens_snapshot) ? it.allergens_snapshot : [],
      spice_level_snapshot: Number(it?.spice_level_snapshot ?? 0),
    })),
  };
}
