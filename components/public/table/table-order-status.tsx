'use client';

import { useEffect, useMemo } from 'react';
import { createClient } from '@/lib/supabase/client';

type Props = {
  tableSessionId: string;
  initialOrders: any[];
  onOrdersUpdate: React.Dispatch<React.SetStateAction<any[]>>;
};

const TERMINAL_ORDER_STATUSES = new Set(['completed', 'cancelled', 'rejected']);

export default function TableOrderStatus({ tableSessionId, initialOrders, onOrdersUpdate }: Props) {
  const activeIdsKey = useMemo(
    () =>
      initialOrders
        .filter((o) => o?.id && !TERMINAL_ORDER_STATUSES.has(o.status))
        .map((o) => o.id)
        .sort()
        .join(','),
    [initialOrders]
  );

  useEffect(() => {
    if (!tableSessionId || !activeIdsKey) return;

    const trackedIds = activeIdsKey.split(',').filter(Boolean);
    const trackedSet = new Set(trackedIds);
    const supabase = createClient();

    // Narrow PostgREST realtime subscription to this table's active order IDs when practical
    const filterConfig =
      trackedIds.length <= 25
        ? {
            event: 'UPDATE' as const,
            schema: 'public',
            table: 'public_order_status',
            filter: `id=in.(${trackedIds.join(',')})`,
          }
        : {
            event: 'UPDATE' as const,
            schema: 'public',
            table: 'public_order_status',
          };

    const channel = supabase
      .channel(`session-status-${tableSessionId}`)
      .on('postgres_changes', filterConfig, (payload: any) => {
        const updatedId = payload.new?.id || payload.old?.id;
        const newStatus = payload.new?.status;

        if (updatedId && trackedSet.has(updatedId)) {
          onOrdersUpdate((prev) =>
            prev.map((order) =>
              order.id === updatedId
                ? { ...order, status: newStatus || order.status }
                : order
            )
          );
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [tableSessionId, activeIdsKey, onOrdersUpdate]);

  return null;
}
