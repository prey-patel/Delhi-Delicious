export type KdsAudioState = 'suspended' | 'running' | 'closed';

export interface KdsOrderSummary {
  id: string;
  status: string;
  order_type?: string;
  items?: unknown[];
}

export const KDS_ALARM_ESCALATION_MS = 30_000;
export const KDS_ALARM_BASE_INTERVAL_MS = 6_000;
export const KDS_ALARM_ESCALATED_INTERVAL_MS = 3_500;
export const KDS_REALTIME_POLL_DISCONNECTED_MS = 5_000;
export const KDS_REALTIME_SAFETY_HEARTBEAT_MS = 8_000;

/** KDS audio defaults ON unless an operator explicitly turned it off. */
export function shouldEnableKdsSoundByDefault(storedValue: string | null | undefined): boolean {
  return storedValue !== 'false';
}

export function readKdsVolume(storedValue: string | null | undefined): number {
  if (!storedValue) return 0.95;
  const parsed = Number(storedValue);
  if (!Number.isFinite(parsed)) return 0.95;
  return Math.min(1, Math.max(0.15, parsed));
}

export function isRealtimeDisconnectedStatus(status: string): boolean {
  return status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT';
}

export function getKdsAlarmIntervalMs(elapsedUnacknowledgedMs: number): {
  intervalMs: number;
  escalated: boolean;
} {
  if (elapsedUnacknowledgedMs >= KDS_ALARM_ESCALATION_MS) {
    return { intervalMs: KDS_ALARM_ESCALATED_INTERVAL_MS, escalated: true };
  }
  return { intervalMs: KDS_ALARM_BASE_INTERVAL_MS, escalated: false };
}

/**
 * Returns newly observed approved order IDs. Only marks them as seen when
 * `commitSeen` is true so an external unlock can still trigger deferred audio.
 */
export function detectNewApprovedOrderIds(
  orders: ReadonlyArray<KdsOrderSummary>,
  seenIds: Set<string>,
  commitSeen = true
): string[] {
  const incoming: string[] = [];
  for (const order of orders) {
    if (order.status === 'approved') {
      if (!seenIds.has(order.id)) {
        incoming.push(order.id);
        if (commitSeen) seenIds.add(order.id);
      }
    } else if (commitSeen) {
      seenIds.add(order.id);
    }
  }
  return incoming;
}

/**
 * When the fallback non-atomic insert path commits `orders` slightly before
 * `order_items`, reload shortly after if an active ticket has no items yet.
 */
export function hasIncompleteActiveOrderItems(orders: ReadonlyArray<KdsOrderSummary>): boolean {
  return orders.some(
    (order) =>
      (order.status === 'approved' || order.status === 'preparing') &&
      (!Array.isArray(order.items) || order.items.length === 0)
  );
}
