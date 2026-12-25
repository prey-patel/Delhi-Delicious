import "server-only";
import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { createAnonClient } from '@/lib/supabase/anon';
import { addDaysWarsaw, getDayOfWeekWarsaw, getWarsawParts, isTimeInWindow, parseTimeToMinutes } from '@/lib/time/warsaw';

export type DbServiceHour = {
  id: string;
  service_type: 'dine_in' | 'reservations' | 'delivery' | 'takeaway';
  day_of_week: number;
  slot_number: number;
  open_time: string;
  close_time: string;
  is_closed: boolean;
  min_lead_time_minutes: number;
  max_preorder_days: number;
  last_order_time: string | null;
  display_order: number;
};

export type DbOperationalStatus = {
  id: string;
  delivery_enabled: boolean;
  takeaway_enabled: boolean;
  reservations_enabled: boolean;
  dine_in_status: string; // 'open', 'closed'
  kitchen_busy_mode: boolean;
  temporary_message_pl: string | null;
  temporary_message_en: string | null;
  estimated_delay_minutes: number;
};

export type DbHolidayClosure = {
  id: string;
  date: string;
  title_pl: string;
  title_en: string;
  affected_service: 'all' | 'dine_in' | 'reservations' | 'delivery' | 'takeaway';
  is_closed: boolean;
  custom_open_time: string | null;
  custom_close_time: string | null;
  message_pl: string | null;
  message_en: string | null;
};

export type ServiceStatusInfo = {
  isOpen: boolean;
  hoursText: string;
  isClosedToday: boolean;
};

export type OpeningHoursPayload = {
  todayDayOfWeek: number;
  dineIn: ServiceStatusInfo;
  delivery: ServiceStatusInfo;
  weeklyHours: {
    dayOfWeek: number;
    dineInHoursText: string;
    deliveryHoursText: string;
  }[];
};

/**
 * Gets the current day of week, time, and date in Europe/Warsaw timezone.
 */
export function getWarsawDateDetails(now: Date = new Date()) {
  const parts = getWarsawParts(now);
  return {
    dayOfWeek: getDayOfWeekWarsaw(parts.dateStr),
    timeString: parts.hhmmss,
    dateString: parts.dateStr,
  };
}

/**
 * Helper to check if a 24h HH:MM time is between open and close times.
 * Handles crossing midnight.
 */
export function isTimeBetween(current: string, open: string, close: string): boolean {
  const mins = parseTimeToMinutes(current);
  return mins !== null && isTimeInWindow(mins, open, close);
}

/**
 * Calculates opening status for a specific service based on settings, operational status, and holidays.
 */
function calculateServiceStatus(
  serviceType: 'dine_in' | 'delivery',
  dayOfWeek: number,
  yesterdayDayOfWeek: number,
  timeString: string,
  serviceHours: DbServiceHour[],
  opStatus: DbOperationalStatus | null,
  todayHolidays: DbHolidayClosure[],
  yesterdayHolidays: DbHolidayClosure[],
  locale: string
): ServiceStatusInfo {
  const isPl = locale === 'pl';
  const closedLabel = isPl ? 'Zamknięte' : 'Closed';
  
  // 1. Check operational_status table overrides
  if (opStatus) {
    if (serviceType === 'delivery' && !opStatus.delivery_enabled) {
      return { isOpen: false, hoursText: closedLabel, isClosedToday: true };
    }
    if (serviceType === 'dine_in' && opStatus.dine_in_status === 'closed') {
      return { isOpen: false, hoursText: closedLabel, isClosedToday: true };
    }
  }

  // Check if yesterday's shift crossed midnight into early morning today
  const yHoliday = yesterdayHolidays.find(h => h.affected_service === serviceType)
    || yesterdayHolidays.find(h => h.affected_service === 'all')
    || null;
  const isYesterdayCarryoverOpen = yHoliday
    ? (!yHoliday.is_closed && !!yHoliday.custom_open_time && !!yHoliday.custom_close_time &&
        yHoliday.custom_close_time.slice(0, 5) < yHoliday.custom_open_time.slice(0, 5) &&
        isTimeBetween(timeString, '00:00', yHoliday.custom_close_time))
    : serviceHours.some(h =>
        h.service_type === serviceType &&
        h.day_of_week === yesterdayDayOfWeek &&
        !h.is_closed &&
        h.close_time.slice(0, 5) < h.open_time.slice(0, 5) &&
        isTimeBetween(timeString, '00:00', h.close_time)
      );

  // 2. Check holiday_closures overrides (preferring service-specific match over 'all')
  const holiday = todayHolidays.find(h => h.affected_service === serviceType)
    || todayHolidays.find(h => h.affected_service === 'all')
    || null;
  if (holiday) {
    if (holiday.is_closed) {
      return { isOpen: isYesterdayCarryoverOpen, hoursText: closedLabel, isClosedToday: true };
    } else if (holiday.custom_open_time && holiday.custom_close_time) {
      const openStr = holiday.custom_open_time.slice(0, 5);
      const closeStr = holiday.custom_close_time.slice(0, 5);
      const hoursText = `${openStr} – ${closeStr}`;
      const isOpen = isTimeBetween(timeString, openStr, closeStr) || isYesterdayCarryoverOpen;
      return { isOpen, hoursText, isClosedToday: false };
    }
  }

  // 3. Normal Service Hours
  const slots = serviceHours.filter(h => h.service_type === serviceType && h.day_of_week === dayOfWeek);
  const activeSlots = slots.filter(s => !s.is_closed);
  
  if (activeSlots.length === 0) {
    return { isOpen: isYesterdayCarryoverOpen, hoursText: closedLabel, isClosedToday: true };
  }

  activeSlots.sort((a, b) => a.slot_number - b.slot_number);

  const hoursText = activeSlots
    .map(s => {
      const open = s.open_time.slice(0, 5);
      const close = s.close_time.slice(0, 5);
      return `${open} – ${close}`;
    })
    .join(', ');

  const isOpen = activeSlots.some(s => isTimeBetween(timeString, s.open_time, s.close_time)) || isYesterdayCarryoverOpen;

  return { isOpen, hoursText, isClosedToday: false };
}

/**
 * Formats a regular weekly schedule list (Monday to Sunday) from service hours.
 */
export function getWeeklyHoursList(serviceHours: DbServiceHour[], locale: string) {
  const isPl = locale === 'pl';
  const closedLabel = isPl ? 'Zamknięte' : 'Closed';
  const daysOrder = [1, 2, 3, 4, 5, 6, 0]; // Mon to Sun
  
  return daysOrder.map(day => {
    // Dine In
    const dineInSlots = serviceHours.filter(h => h.service_type === 'dine_in' && h.day_of_week === day && !h.is_closed);
    dineInSlots.sort((a, b) => a.slot_number - b.slot_number);
    const dineInText = dineInSlots.length > 0 
      ? dineInSlots.map(s => `${s.open_time.slice(0, 5)} – ${s.close_time.slice(0, 5)}`).join(', ') 
      : closedLabel;
      
    // Delivery
    const deliverySlots = serviceHours.filter(h => h.service_type === 'delivery' && h.day_of_week === day && !h.is_closed);
    deliverySlots.sort((a, b) => a.slot_number - b.slot_number);
    const deliveryText = deliverySlots.length > 0 
      ? deliverySlots.map(s => `${s.open_time.slice(0, 5)} – ${s.close_time.slice(0, 5)}`).join(', ') 
      : closedLabel;
      
    return {
      dayOfWeek: day,
      dineInHoursText: dineInText,
      deliveryHoursText: deliveryText
    };
  });
}

/**
 * Main server-side function to retrieve prepared opening hours data.
 */
async function fetchPublicOpeningHours(locale: string): Promise<OpeningHoursPayload> {
  const emptyPayload: OpeningHoursPayload = {
    todayDayOfWeek: new Date().getDay(),
    dineIn: { isOpen: false, hoursText: locale === 'pl' ? 'Zamknięte' : 'Closed', isClosedToday: true },
    delivery: { isOpen: false, hoursText: locale === 'pl' ? 'Zamknięte' : 'Closed', isClosedToday: true },
    weeklyHours: []
  };

  try {
    const supabase = createAnonClient();
    const { dayOfWeek, timeString, dateString } = getWarsawDateDetails();
    const yesterdayDateString = addDaysWarsaw(dateString, -1);
    const yesterdayDayOfWeek = getDayOfWeekWarsaw(yesterdayDateString);
    
    // Fetch service hours, operational status, and holiday overrides (including custom holiday hours) concurrently
    const [serviceHoursRes, opStatusRes, holidayRes] = await Promise.all([
      supabase
        .from('service_hours')
        .select('id, service_type, day_of_week, slot_number, open_time, close_time, is_closed, min_lead_time_minutes, max_preorder_days, last_order_time, display_order')
        .in('service_type', ['dine_in', 'delivery'])
        .order('day_of_week', { ascending: true })
        .order('display_order', { ascending: true }),
      supabase
        .from('operational_status')
        .select('id, delivery_enabled, takeaway_enabled, reservations_enabled, dine_in_status, kitchen_busy_mode, temporary_message_pl, temporary_message_en, estimated_delay_minutes')
        .maybeSingle(),
      supabase
        .from('holiday_closures')
        .select('id, date, title_pl, title_en, affected_service, is_closed, custom_open_time, custom_close_time, message_pl, message_en')
        .in('date', [dateString, yesterdayDateString])
    ]);

    const serviceHours = (serviceHoursRes.data || []) as DbServiceHour[];
    const opStatus = opStatusRes.data as DbOperationalStatus | null;
    const allHolidays = (holidayRes.data || []) as DbHolidayClosure[];
    const todayHolidays = allHolidays.filter(h => h.date === dateString);
    const yesterdayHolidays = allHolidays.filter(h => h.date === yesterdayDateString);

    const dineInStatus = calculateServiceStatus('dine_in', dayOfWeek, yesterdayDayOfWeek, timeString, serviceHours, opStatus, todayHolidays, yesterdayHolidays, locale);
    const deliveryStatus = calculateServiceStatus('delivery', dayOfWeek, yesterdayDayOfWeek, timeString, serviceHours, opStatus, todayHolidays, yesterdayHolidays, locale);
    const weeklyHours = getWeeklyHoursList(serviceHours, locale);

    return {
      todayDayOfWeek: dayOfWeek,
      dineIn: dineInStatus,
      delivery: deliveryStatus,
      weeklyHours
    };
  } catch (err) {
    console.error('Failed to get public opening hours:', err);
    return emptyPayload;
  }
}

// 1. Cross-request data caching with Next.js unstable_cache
const getCachedPublicOpeningHours = (locale: string) => {
  return unstable_cache(
    async () => fetchPublicOpeningHours(locale),
    ['public-opening-hours', locale], // Include locale to avoid cross-language cache mixups
    {
      revalidate: 120, // Cache for 2 minutes
      tags: ['public-opening-hours']
    }
  )();
};

// 2. Request deduplication using React cache
export const getPublicOpeningHours = cache(async (locale: string) => {
  return getCachedPublicOpeningHours(locale);
});
