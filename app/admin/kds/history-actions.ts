'use server';

import {createAdminClient} from '@/lib/supabase/admin';
import { validateKdsAccess } from '@/lib/auth/guards';
import { parseKdsHistoryFilters, type KdsHistoryOrder } from '@/lib/kds/history';
import { loadKitchenOrderHistory } from '@/lib/kds/history-query';

export async function fetchKdsHistoryAction(rawFilters?: {
  day?: string;
  query?: string;
  orderType?: string;
  statusFilter?: string;
  page?: number;
}): Promise<{
  success: boolean;
  orders?: KdsHistoryOrder[];
  hasMore?: boolean;
  activeDay?: string | null;
  error?: string;
}> {
  try {
    await validateKdsAccess();

    const filters = parseKdsHistoryFilters(rawFilters);
    const supabase = createAdminClient();
    const result = await loadKitchenOrderHistory(supabase, filters);

    return {
      success: true,
      orders: result.orders,
      hasMore: result.hasMore,
      activeDay: result.activeDay,
    };
  } catch (err: any) {
    console.error('fetchKdsHistoryAction error:', err);
    return {
      success: false,
      error: err?.message || 'Failed to load kitchen order history.',
    };
  }
}
