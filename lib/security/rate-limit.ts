import crypto from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';

export type RateLimitAction =
  | 'contact'
  | 'order'
  | 'reservation'
  | 'order_status_lookup'
  | 'reservation_status_lookup'
  | 'delivery_fee'
  | 'address_autocomplete'
  | 'reverse_geocode'
  | 'review'
  | 'table_service'
  | 'kds_kiosk_unlock';

export interface RateLimitOptions {
  /**
   * When true (default), DB unavailability blocks the request (essential before paid Google Maps calls and writes).
   * Set false only on read-only status lookups to fall back to the bounded in-memory sliding window.
   */
  failClosed?: boolean;
}

const LEGACY_ACTION_FALLBACK: Record<RateLimitAction, RateLimitAction> = {
  contact: 'contact',
  order: 'order',
  reservation: 'reservation',
  order_status_lookup: 'order_status_lookup',
  reservation_status_lookup: 'reservation_status_lookup',
  delivery_fee: 'order_status_lookup',
  address_autocomplete: 'order_status_lookup',
  reverse_geocode: 'order_status_lookup',
  review: 'contact',
  table_service: 'order',
  kds_kiosk_unlock: 'order_status_lookup',
};

const MAX_MEMORY_BUCKETS = 5000;
const memoryStore = new Map<string, number[]>();

function checkMemoryWindow(scopedKey: string, limit: number, windowSeconds: number): {
  limited: boolean;
  retryAfterSeconds: number;
} {
  const nowMs = Date.now();
  const windowMs = windowSeconds * 1000;
  const cutoff = nowMs - windowMs;

  const existing = (memoryStore.get(scopedKey) || []).filter((ts) => ts > cutoff);
  if (existing.length >= limit) {
    const oldest = existing[0];
    const elapsedSec = Math.floor((nowMs - oldest) / 1000);
    memoryStore.set(scopedKey, existing);
    return { limited: true, retryAfterSeconds: Math.max(1, windowSeconds - elapsedSec) };
  }

  existing.push(nowMs);
  if (memoryStore.size >= MAX_MEMORY_BUCKETS && !memoryStore.has(scopedKey)) {
    const firstKey = memoryStore.keys().next().value;
    if (firstKey) memoryStore.delete(firstKey);
  }
  memoryStore.set(scopedKey, existing);
  return { limited: false, retryAfterSeconds: 0 };
}

/**
 * Generates an HMAC-SHA256 identifier strictly scoped to the given rate-limit bucket.
 */
export function hashRateLimitIdentifier(
  actionType: RateLimitAction,
  secret: string,
  identifier: string
): string {
  return crypto.createHmac('sha256', secret).update(`${actionType}:${identifier}`).digest('hex');
}

/**
 * Checks if a hashed identifier has exceeded the submission rate limit for an independent bucket.
 * Isolates buckets both via distinct `action_type` and prefixed `ip_hash` so categories never collide,
 * even if the incremental CHECK-constraint migration has not been applied yet.
 */
export async function isRateLimited(
  ipHash: string,
  actionType: RateLimitAction,
  limit: number,
  windowSeconds: number,
  options: RateLimitOptions = {}
): Promise<{ limited: boolean; retryAfterSeconds: number }> {
  const failClosed = options.failClosed !== false;
  const scopedIpHash = `${actionType}:${ipHash}`;
  const now = new Date();
  const windowAgo = new Date(now.getTime() - windowSeconds * 1000).toISOString();

  try {
    const adminClient = createAdminClient();

    // Opportunistically prune stale rows (~5% of calls) to limit background write churn
    if (Math.random() < 0.05) {
      const pruneTime = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
      adminClient
        .from('rate_limits')
        .delete()
        .lt('created_at', pruneTime)
        .then(({ error }) => {
          if (error) {
            console.error('[Rate Limit Cleanup Error]:', error.message);
          }
        });
    }

    const legacyType = LEGACY_ACTION_FALLBACK[actionType];
    const actionTypesToMatch =
      legacyType !== actionType ? [actionType, legacyType] : [actionType];

    // Query matching bucket entries (scopedIpHash prevents cross-bucket collision; also match bare legacy hash only for legacy types)
    const ipMatches =
      actionType === legacyType ? [scopedIpHash, ipHash] : [scopedIpHash];

    const { data, error, count } = await adminClient
      .from('rate_limits')
      .select('created_at', { count: 'exact' })
      .in('ip_hash', ipMatches)
      .in('action_type', actionTypesToMatch)
      .gte('created_at', windowAgo)
      .order('created_at', { ascending: true });

    if (error) {
      console.error(`[Rate Limit DB Error] failed to select count for ${actionType}:`, error.message);
      throw new Error('Database lookup failure');
    }

    const currentCount = count || 0;

    if (currentCount >= limit && data && data.length > 0) {
      const oldestActive = new Date(data[0].created_at).getTime();
      const elapsedSeconds = Math.floor((now.getTime() - oldestActive) / 1000);
      const retryAfterSeconds = Math.max(1, windowSeconds - elapsedSeconds);
      return { limited: true, retryAfterSeconds };
    }

    let { error: insertError } = await adminClient.from('rate_limits').insert({
      ip_hash: scopedIpHash,
      action_type: actionType,
    });

    // If new CHECK constraint migration is pending, persist under mapped legacy column while preserving isolated scopedIpHash
    if (insertError && insertError.code === '23514' && legacyType !== actionType) {
      const fallbackRes = await adminClient.from('rate_limits').insert({
        ip_hash: scopedIpHash,
        action_type: legacyType,
      });
      insertError = fallbackRes.error;
    }

    if (insertError) {
      console.error(`[Rate Limit DB Error] failed to insert entry for ${actionType}:`, insertError.message);
      throw new Error('Database insertion failure');
    }

    return { limited: false, retryAfterSeconds: 0 };
  } catch (err: any) {
    console.error(`[Rate Limit Exception] for ${actionType}:`, err?.message || err);
    if (!failClosed) {
      return checkMemoryWindow(scopedIpHash, limit, windowSeconds);
    }
    throw err;
  }
}
