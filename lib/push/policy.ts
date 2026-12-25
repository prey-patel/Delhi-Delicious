export type Kind =
  | 'pending-admin'
  | 'approved-kds'
  | 'reservation'
  | 'order-cancelled'
  | 'reservation-cancelled'
  | 'table-service'
  | 'delivery-ready'
  | 'order-acknowledged'
  | 'test';

export type PushTransport = 'webpush' | 'fcm';
export type PushPlatform = 'web' | 'android' | 'ios';
export type NotificationLifecycleStatus =
  | 'queued'
  | 'pending'
  | 'sent'
  | 'received'
  | 'displayed'
  | 'acknowledged'
  | 'failed';

export const defaults = {
  orders: true,
  reservations: true,
  cancellations: true,
  tableService: true,
  delivery: true,
  vibration: true,
  backup: false,
  sound: 'alarm-drum-bass',
  volume: 95,
  repeatSec: 30,
  escalateSec: 60,
  version: 2,
};

export type Preferences = typeof defaults;

export const REPEATING_ALERT_KINDS: ReadonlySet<Kind> = new Set<Kind>([
  'pending-admin',
  'approved-kds',
  'table-service',
  'delivery-ready',
]);

export function isRepeatingAlertKind(kind: Kind): boolean {
  return REPEATING_ALERT_KINDS.has(kind);
}

export function normalize(value: Partial<Preferences> = {}): Preferences {
  const clean = { ...defaults };
  for (const k of ['orders', 'reservations', 'cancellations', 'tableService', 'delivery', 'vibration', 'backup'] as const) {
    if (typeof value[k] === 'boolean') clean[k] = value[k];
  }
  if (typeof value.sound === 'string' && value.sound.trim().length > 0 && value.sound.length <= 200) {
    clean.sound = value.sound.trim();
  }
  if (typeof value.volume === 'number' && Number.isFinite(value.volume)) {
    clean.volume = Math.min(100, Math.max(10, Math.round(value.volume)));
  }
  if (typeof value.repeatSec === 'number' && [15, 30, 45, 60, 120].includes(value.repeatSec)) {
    clean.repeatSec = value.repeatSec;
  }
  if (typeof value.escalateSec === 'number' && [30, 60, 90, 120, 180].includes(value.escalateSec)) {
    clean.escalateSec = value.escalateSec;
  }
  return clean;
}

export function eligible(p: Preferences, kind: Kind, elapsed: number, backupAfterSec = 60): boolean {
  if (kind === 'order-acknowledged' || kind === 'test') return true;
  if (kind === 'reservation') return p.reservations;
  if (kind.endsWith('-cancelled')) return p.cancellations;
  if (kind === 'table-service') return p.tableService;
  if (kind === 'delivery-ready') return p.delivery;
  if (kind === 'pending-admin') return p.orders && (!p.backup || elapsed >= backupAfterSec);
  if (kind === 'approved-kds') return p.orders && (!p.backup || elapsed >= backupAfterSec);
  return true;
}

/**
 * Computes the active reminder slot and next scheduled slot in seconds.
 * Default production cadence: repeat every 30s and escalate at 60s.
 */
export function timing(age: number, interval = 30, owner = 60): { slot: number; next: number } {
  const safeInterval = Math.max(15, Number.isFinite(interval) ? interval : 30);
  const safeOwner = Math.max(15, Number.isFinite(owner) ? owner : 60);
  const safeAge = Math.max(0, Number.isFinite(age) ? age : 0);
  const regular = Math.floor(safeAge / safeInterval) * safeInterval;
  const slots = [0, 60, safeOwner, regular, regular + safeInterval];
  return {
    slot: Math.max(...slots.filter((n) => n <= safeAge)),
    next: Math.min(...slots.filter((n) => n > safeAge)),
  };
}

export function allowedEndpoint(value: string): boolean {
  try {
    const u = new URL(value);
    return (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      ['fcm.googleapis.com', 'push.apple.com', 'notify.windows.com', 'push.services.mozilla.com'].some(
        (host) => u.hostname === host || u.hostname.endsWith('.' + host)
      )
    );
  } catch {
    return false;
  }
}

export function isValidFcmToken(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 64 &&
    value.length <= 4096 &&
    /^[A-Za-z0-9_:-]+$/.test(value)
  );
}

export function fcmEndpointForToken(token: string): string {
  return `fcm:${token}`;
}

export function buildAlertKey(kind: Kind, entityId: string): string {
  return `${kind}:${entityId}`;
}

export function inferStopKindsForTransition(
  entityType: 'order' | 'reservation' | 'table_service',
  oldStatus: string | null | undefined,
  newStatus: string | null | undefined
): Kind[] {
  if (entityType === 'table_service') {
    return newStatus && newStatus !== 'waiting' ? ['table-service'] : [];
  }
  if (entityType === 'reservation') {
    return oldStatus === 'pending' && newStatus !== 'pending' ? ['reservation'] : [];
  }
  const stops: Kind[] = [];
  if (oldStatus === 'pending' && newStatus && newStatus !== 'pending') {
    stops.push('pending-admin');
  }
  if (oldStatus === 'approved' && newStatus && newStatus !== 'approved') {
    stops.push('approved-kds');
  }
  if (oldStatus === 'ready_for_pickup' && newStatus && newStatus !== 'ready_for_pickup') {
    stops.push('delivery-ready');
  }
  return stops;
}

export function isAlertPayloadStale(
  sentAtIso: string | null | undefined,
  maxAgeMs = 15 * 60 * 1000,
  nowMs = Date.now()
): boolean {
  if (!sentAtIso) return false;
  const parsed = Date.parse(sentAtIso);
  if (!Number.isFinite(parsed)) return false;
  return nowMs - parsed > maxAgeMs;
}
