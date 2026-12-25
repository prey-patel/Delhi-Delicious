export const REFERENCE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const REFERENCE_PREFIXES = ['T', 'D', 'Q', 'M', 'P', 'C', 'R'] as const;
export type ReferencePrefix = (typeof REFERENCE_PREFIXES)[number];

const NEW_REFERENCE_PATTERN =
  /^([TDQMPCR])([0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01]))([23456789ABCDEFGHJKMNPQRSTUVWXYZ]{3})$/;
const LEGACY_REFERENCE_PATTERN = /^([DTQR])-?([23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6})$/;
const SUFFIX_CHAR_PATTERN = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{3}$/;

const warsawDateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Warsaw',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function formatWarsawYYMMDD(input: Date | string | number = new Date()): string {
  const date = input instanceof Date ? input : new Date(input);
  const parts = warsawDateFormatter.formatToParts(date);
  let year = '';
  let month = '';
  let day = '';
  for (const part of parts) {
    if (part.type === 'year') year = part.value;
    if (part.type === 'month') month = part.value;
    if (part.type === 'day') day = part.value;
  }
  const yy = String(Number(year) % 100).padStart(2, '0');
  const mm = month.padStart(2, '0');
  const dd = day.padStart(2, '0');
  return `${yy}${mm}${dd}`;
}

export function resolveReferencePrefix(options: {
  kind: 'order' | 'reservation';
  orderType?: string | null;
  source?: string | null;
}): ReferencePrefix {
  if (options.kind === 'reservation') return 'R';
  if (options.orderType === 'catering' || options.source === 'catering') return 'C';
  if (options.orderType === 'dine_in' || options.source === 'qr') return 'Q';
  if (options.source === 'phone') return 'P';
  if (options.source === 'admin' || options.source === 'walk_in') return 'M';
  if (options.orderType === 'delivery') return 'D';
  return 'T';
}

export function generateRandomReferenceSuffix(length = 3): string {
  const len = REFERENCE_ALPHABET.length; // 31
  const maxValidByte = Math.floor(256 / len) * len; // 248 (uniform unbiased sampling)
  const cryptoObj = globalThis.crypto;
  let out = '';

  if (cryptoObj?.getRandomValues) {
    const buf = new Uint8Array(16);
    while (out.length < length) {
      cryptoObj.getRandomValues(buf);
      for (let i = 0; i < buf.length && out.length < length; i++) {
        if (buf[i] < maxValidByte) {
          out += REFERENCE_ALPHABET[buf[i] % len];
        }
      }
    }
    return out;
  }

  while (out.length < length) {
    out += REFERENCE_ALPHABET[Math.floor(Math.random() * len)];
  }
  return out;
}

export function generateOrderReference(options: {
  kind: 'order' | 'reservation';
  orderType?: string | null;
  source?: string | null;
  date?: Date | string | number;
  suffix?: string;
}): string {
  const prefix = resolveReferencePrefix(options);
  const yymmdd = formatWarsawYYMMDD(options.date ?? new Date());
  const suffix = options.suffix ? options.suffix.toUpperCase() : generateRandomReferenceSuffix(3);
  if (!SUFFIX_CHAR_PATTERN.test(suffix)) {
    throw new Error(`Invalid tracking reference suffix: ${suffix}`);
  }
  return `${prefix}${yymmdd}${suffix}`;
}

/**
 * Normalizes both the current XYYMMDDXXX format (10 chars, uppercase, no hyphen)
 * and historical X-YYYYYY format for backward-compatible search and lookup.
 */
export function normalizeReference(input: string): string | null {
  const stripped = input.trim().replace(/^#/, '').replace(/\s+/g, '').toUpperCase();
  const compactNew = stripped.replace(/-/g, '');
  const newMatch = NEW_REFERENCE_PATTERN.exec(compactNew);
  if (newMatch) {
    return `${newMatch[1]}${newMatch[2]}${newMatch[3]}`;
  }
  const legacyMatch = LEGACY_REFERENCE_PATTERN.exec(stripped);
  return legacyMatch ? `${legacyMatch[1]}-${legacyMatch[2]}` : null;
}

export function isReservationReference(normalizedCode: string | null | undefined): boolean {
  return typeof normalizedCode === 'string' && normalizedCode.startsWith('R');
}

export function isReferenceConflictError(
  error: { code?: string | null; message?: string | null; details?: string | null } | null | undefined
): boolean {
  if (!error || error.code !== '23505') return false;
  const text = `${error.message || ''} ${error.details || ''}`.toLowerCase();
  if (text.includes('idempotency')) return false;
  return text.includes('reference_code') || text.includes('reference');
}

export async function executeWithReferenceRetry<T>(options: {
  maxAttempts?: number;
  generate: () => string;
  attempt: (referenceCode: string) => Promise<{ result: T; retryReferenceConflict?: boolean }>;
}): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 8);
  let lastResult!: T;
  for (let i = 0; i < maxAttempts; i++) {
    const code = options.generate();
    const { result, retryReferenceConflict } = await options.attempt(code);
    lastResult = result;
    if (!retryReferenceConflict) {
      return result;
    }
  }
  return lastResult;
}
