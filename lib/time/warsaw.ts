export const WARSAW_TIMEZONE = 'Europe/Warsaw';

export interface WarsawDateTimeParts {
  year: number;
  month: number;
  day: number;
  dayOfWeek: number; // 0 = Sun, 1 = Mon ... 6 = Sat
  dateStr: string;   // YYYY-MM-DD
  hour: number;      // 0..23
  minute: number;    // 0..59
  second: number;    // 0..59
  timeMinutes: number; // 0..1439
  hhmm: string;      // HH:MM
  hhmmss: string;    // HH:MM:SS
}

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const warsawFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: WARSAW_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
  hourCycle: 'h23',
});

export function getWarsawParts(input: Date | string | number = new Date()): WarsawDateTimeParts {
  const date = input instanceof Date ? input : new Date(input);
  const parts = warsawFormatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }

  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const rawHour = Number(map.hour);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.minute);
  const second = Number(map.second);
  const dayOfWeek = WEEKDAY_INDEX[map.weekday] ?? 0;

  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const hh = String(hour).padStart(2, '0');
  const min = String(minute).padStart(2, '0');
  const sec = String(second).padStart(2, '0');

  return {
    year,
    month,
    day,
    dayOfWeek,
    dateStr: `${year}-${mm}-${dd}`,
    hour,
    minute,
    second,
    timeMinutes: hour * 60 + minute,
    hhmm: `${hh}:${min}`,
    hhmmss: `${hh}:${min}:${sec}`,
  };
}

export function getWarsawDateStr(input: Date | string | number = new Date()): string {
  return getWarsawParts(input).dateStr;
}

export function parseTimeToMinutes(timeStr: string | null | undefined): number | null {
  if (!timeStr) return null;
  const parts = String(timeStr).trim().split(':');
  if (parts.length < 2) return null;
  const hh = Number(parts[0]);
  const mm = Number(parts[1]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 24 || mm < 0 || mm > 59) {
    return null;
  }
  if (hh === 24 && mm !== 0) return null;
  return hh * 60 + mm;
}

export function addDaysWarsaw(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  // Use UTC noon to avoid any DST boundary ambiguity when adding calendar days
  const shifted = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  const yy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getDayOfWeekWarsaw(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

/**
 * Converts a wall-clock YYYY-MM-DD and HH:MM(:SS) in Europe/Warsaw into an accurate UTC Date,
 * accounting for CET (+01:00) and CEST (+02:00) DST transitions.
 */
export function warsawLocalToUtcDate(dateStr: string, timeStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hhStr, mmStr, ssStr] = timeStr.split(':');
  const hh = Number(hhStr ?? 0);
  const mm = Number(mmStr ?? 0);
  const ss = Number(ssStr ?? 0);

  const localAsUtc = Date.UTC(y, m - 1, d, hh, mm, ss);
  const firstGuessParts = getWarsawParts(new Date(localAsUtc));
  const firstOffsetMs =
    Date.UTC(
      firstGuessParts.year,
      firstGuessParts.month - 1,
      firstGuessParts.day,
      firstGuessParts.hour,
      firstGuessParts.minute,
      firstGuessParts.second
    ) - localAsUtc;

  const secondGuessMs = localAsUtc - firstOffsetMs;
  const secondGuessParts = getWarsawParts(new Date(secondGuessMs));
  const secondOffsetMs =
    Date.UTC(
      secondGuessParts.year,
      secondGuessParts.month - 1,
      secondGuessParts.day,
      secondGuessParts.hour,
      secondGuessParts.minute,
      secondGuessParts.second
    ) - secondGuessMs;

  return new Date(localAsUtc - secondOffsetMs);
}

export function warsawLocalToUtcIso(dateStr: string, timeStr: string): string {
  return warsawLocalToUtcDate(dateStr, timeStr).toISOString();
}

/**
 * Returns [startUtcIso, endExclusiveUtcIso) for a Warsaw calendar date range [startDateStr, endDateStr].
 */
export function getWarsawDayUtcBounds(
  startDateStr: string,
  endDateStr: string = startDateStr
): { startUtcIso: string; endExclusiveUtcIso: string } {
  const nextDayStr = addDaysWarsaw(endDateStr, 1);
  return {
    startUtcIso: warsawLocalToUtcIso(startDateStr, '00:00:00'),
    endExclusiveUtcIso: warsawLocalToUtcIso(nextDayStr, '00:00:00'),
  };
}

export function formatWarsawDateTime(
  input: Date | string | number,
  locale: 'pl' | 'en' | string = 'pl'
): string {
  const date = input instanceof Date ? input : new Date(input);
  return new Intl.DateTimeFormat(locale === 'pl' ? 'pl-PL' : 'en-GB', {
    timeZone: WARSAW_TIMEZONE,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatWarsawTime(input: Date | string | number): string {
  const date = input instanceof Date ? input : new Date(input);
  return new Intl.DateTimeFormat('pl-PL', {
    timeZone: WARSAW_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/**
 * Evaluates whether currentMinutes falls inside [open, close), supporting shifts that cross midnight.
 * Example: open=18:00 (1080), close=02:00 (120) on day D covers 18:00..23:59 on day D, and
 * 00:00..02:00 on day D+1 when checked via isPrevDayShift.
 */
export function isTimeInWindow(
  currentMinutes: number,
  openTimeStr: string | null | undefined,
  closeTimeStr: string | null | undefined,
  checkOvernightCarryover = false
): boolean {
  const openMin = parseTimeToMinutes(openTimeStr);
  const closeMin = parseTimeToMinutes(closeTimeStr);
  if (openMin === null || closeMin === null) return false;

  if (closeMin > openMin) {
    if (checkOvernightCarryover) return false;
    return currentMinutes >= openMin && currentMinutes < closeMin;
  }

  // Overnight shift (e.g., 18:00 -> 02:00, or 00:00 -> 00:00 24h)
  if (closeMin === openMin) {
    return !checkOvernightCarryover;
  }

  if (checkOvernightCarryover) {
    // Yesterday's late-night shift spills into [00:00, closeMin) today
    return currentMinutes < closeMin;
  }
  return currentMinutes >= openMin;
}
