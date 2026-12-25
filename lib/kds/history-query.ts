import type { SupabaseClient } from '@supabase/supabase-js';
import {
  KDS_HISTORY_PAGE_SIZE,
  mapKitchenHistoryRow,
  normalizeHistorySearchFragment,
  parseKdsHistoryFilters,
  resolveHistoryDateBounds,
  resolveHistoryStatuses,
  type KdsHistoryOrder,
} from '@/lib/kds/history';
import { sanitizePostgrestSearchTerm } from '@/lib/security/postgrest';
import { addDaysWarsaw, getWarsawDateStr, getWarsawDayUtcBounds } from '@/lib/time/warsaw';
import { normalizeReference } from '@/lib/tracking';

/** Strictly allowlisted kitchen-only fields — zero customer PII, payment details, totals, or tokens. */
const kitchenHistoryFields = `
  id, reference_code, status, order_type, customer_name, customer_notes,
  created_at, approved_at, preparing_at, ready_at, dispatched_at, completed_at,
  table_id, table_session_id,
  dining_tables(table_number),
  items:order_items(
    id, order_id, item_name_pl, item_name_en, quantity, customer_notes, kitchen_notes,
    allergens_snapshot, spice_level_snapshot
  )
` as const;

export async function loadKitchenOrderHistory(
  db: SupabaseClient,
  rawFilters?: unknown
): Promise<{
  orders: KdsHistoryOrder[];
  hasMore: boolean;
  activeDay: string | null;
}> {
  const filters = parseKdsHistoryFilters(rawFilters);
  const statuses = resolveHistoryStatuses(filters.statusFilter);
  const todayWarsaw = getWarsawDateStr();
  const bounds = resolveHistoryDateBounds(
    filters.day,
    todayWarsaw,
    addDaysWarsaw,
    getWarsawDayUtcBounds
  );

  let exactRef: string | null = null;
  let partialPattern: string | null = null;

  if (filters.query) {
    exactRef = normalizeReference(filters.query);
    if (!exactRef) {
      const fragment = normalizeHistorySearchFragment(filters.query);
      const safe = sanitizePostgrestSearchTerm(fragment, 40);
      if (!safe) {
        return {
          orders: [],
          hasMore: false,
          activeDay: bounds ? bounds.targetDate : null,
        };
      }
      partialPattern = `%${safe}%`;
    }
  }

  let q = db
    .from('orders')
    .select(kitchenHistoryFields)
    .in('status', statuses);

  if (filters.orderType !== 'all') {
    q = q.eq('order_type', filters.orderType);
  }

  if (bounds) {
    q = q
      .gte('created_at', bounds.startUtcIso)
      .lt('created_at', bounds.endExclusiveUtcIso);
  }

  if (exactRef) {
    q = q.eq('reference_code', exactRef);
  } else if (partialPattern) {
    q = q.ilike('reference_code', partialPattern);
  }

  const offset = (filters.page - 1) * KDS_HISTORY_PAGE_SIZE;
  const { data, error } = await q
    .order('created_at', { ascending: false })
    .range(offset, offset + KDS_HISTORY_PAGE_SIZE);

  if (error) throw error;

  const rows = Array.isArray(data) ? data : [];
  const hasMore = rows.length > KDS_HISTORY_PAGE_SIZE;
  const pageRows = rows.slice(0, KDS_HISTORY_PAGE_SIZE);

  return {
    orders: pageRows.map(mapKitchenHistoryRow),
    hasMore,
    activeDay: bounds ? bounds.targetDate : null,
  };
}
