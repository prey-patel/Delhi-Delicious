'use server';

import {rememberTracking} from '@/lib/recent-tracking';
import { executeWithReferenceRetry, generateOrderReference, isReferenceConflictError } from '@/lib/tracking';
import crypto from 'crypto';
import { headers } from 'next/headers';
import { createAdminClient } from '@/lib/supabase/admin';
import { reservationRequestSchema } from '@/lib/validation/reservations';
import { z } from 'zod';

import { isRateLimited, hashRateLimitIdentifier } from '@/lib/security/rate-limit';
import {
  sendReservationRequestReceivedCustomerEmail,
  sendReservationNewAdminEmail
} from '@/lib/email/send-reservation-emails';
import {
  getDayOfWeekWarsaw,
  getWarsawDateStr,
  addDaysWarsaw,
  isTimeInWindow,
  parseTimeToMinutes,
  warsawLocalToUtcDate,
} from '@/lib/time/warsaw';

export async function createReservationRequestAction(rawData: z.infer<typeof reservationRequestSchema>) {
  try {
    // 1. Validate fields with Zod
    const data = reservationRequestSchema.parse(rawData);

    // 2. Rate limiting check (using hashed client IP)
    const headersList = await headers();
    const ip = headersList.get('x-forwarded-for')?.split(',')[0] || headersList.get('x-real-ip') || '127.0.0.1';
    const secret = process.env.RESERVATION_IP_HASH_SECRET;
    if (!secret) {
      console.error('ERROR: RESERVATION_IP_HASH_SECRET is missing in environment!');
      return {
        success: false,
        error: data.source_language === 'pl'
          ? 'Wystąpił błąd serwera. Spróbuj ponownie później.'
          : 'Server configuration error. Please try again later.'
      };
    }
    const ipHash = hashRateLimitIdentifier('reservation', secret, ip);

    try {
      const rateCheck = await isRateLimited(ipHash, 'reservation', 8, 3600); // 8 requests per hour (supports restaurant/shared Wi-Fi)
      if (rateCheck.limited) {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? `Zbyt wiele prób rezerwacji. Spróbuj ponownie za ${Math.ceil(rateCheck.retryAfterSeconds / 60)} min.`
            : `Too many reservation requests. Please try again in ${Math.ceil(rateCheck.retryAfterSeconds / 60)} min.`
        };
      }
    } catch (err) {
      // Fail-closed fallback: return request verification failure error
      return {
        success: false,
        error: data.source_language === 'pl'
          ? 'Wystąpił błąd weryfikacji żądania. Spróbuj ponownie później.'
          : 'Request verification failed. Please try again later.'
      };
    }

    const adminClient = createAdminClient();

    // 3. Past Date / Time, Min Lead Time & Max Days Ahead Verification in Europe/Warsaw
    const nowUtc = new Date();
    const todayWarsawStr = getWarsawDateStr(nowUtc);
    const targetStartUtc = warsawLocalToUtcDate(data.reservation_date, data.reservation_time);
    if (Number.isNaN(targetStartUtc.getTime())) {
      return {
        success: false,
        error: data.source_language === 'pl'
          ? 'Nieprawidłowa data lub godzina rezerwacji.'
          : 'Invalid reservation date or time.'
      };
    }

    if (targetStartUtc.getTime() < nowUtc.getTime()) {
      return {
        success: false,
        error: data.source_language === 'pl'
          ? 'Data rezerwacji nie może być w przeszłości.'
          : 'Reservation date cannot be in the past.'
      };
    }

    // 3.5. Dynamic Reservation Rules & Limits Verification
    const { data: reservationSettingsRows } = await adminClient
      .from('system_settings')
      .select('key, value')
      .in('key', [
        'reservation_max_guests',
        'reservation_min_lead_time_hours',
        'reservation_max_days_ahead'
      ]);

    const resSettingsMap: Record<string, any> = {};
    (reservationSettingsRows || []).forEach((row: any) => {
      resSettingsMap[row.key] = row.value;
    });

    const maxGuests = resSettingsMap.reservation_max_guests !== undefined
      ? Number(resSettingsMap.reservation_max_guests)
      : 8;
    const minLeadHours = resSettingsMap.reservation_min_lead_time_hours !== undefined
      ? Number(resSettingsMap.reservation_min_lead_time_hours)
      : 0;
    const maxDaysAhead = resSettingsMap.reservation_max_days_ahead !== undefined
      ? Number(resSettingsMap.reservation_max_days_ahead)
      : 90;

    if (data.guests_count > maxGuests) {
      return {
        success: false,
        error: data.source_language === 'pl'
          ? `Maksymalna liczba gości dla rezerwacji online to ${maxGuests}.`
          : `Maximum allowed guests per online booking is ${maxGuests}.`
      };
    }

    if (minLeadHours > 0) {
      const diffMs = targetStartUtc.getTime() - nowUtc.getTime();
      if (diffMs < minLeadHours * 3600 * 1000) {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? `Rezerwacje należy składać z co najmniej ${minLeadHours}-godzinnym wyprzedzeniem.`
            : `Reservations must be submitted at least ${minLeadHours} hours in advance.`
        };
      }
    }

    if (maxDaysAhead > 0) {
      const maxDateStr = addDaysWarsaw(todayWarsawStr, maxDaysAhead);
      if (data.reservation_date > maxDateStr) {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? `Rezerwacje można składać maksymalnie ${maxDaysAhead} dni naprzód.`
            : `Reservations can be booked up to ${maxDaysAhead} days in advance.`
        };
      }
    }

    // 4. Operational Settings Verification
    const { data: opStatus } = await adminClient
      .from('operational_status')
      .select('reservations_enabled')
      .single();

    if (!opStatus?.reservations_enabled) {
      return {
        success: false,
        error: data.source_language === 'pl'
          ? 'Rezerwacje stolików online są obecnie wyłączone.'
          : 'Online table reservations are currently disabled.'
      };
    }

    // 5. Holiday Closures Verification (service-specific + custom hours)
    const { data: holiday,error: holidayError } = await adminClient
      .from('holiday_closures')
      .select('id, title_pl, title_en, affected_service, is_closed, custom_open_time, custom_close_time')
      .eq('date', data.reservation_date)
      .in('affected_service', ['all', 'reservations'])
      .maybeSingle();

    if (holiday?.is_closed) {
      const holidayName = data.source_language === 'pl' ? holiday.title_pl : holiday.title_en;
      return {
        success: false,
        error: data.source_language === 'pl'
          ? `Restauracja jest zamknięta w tym dniu z powodu: ${holidayName}`
          : `The restaurant is closed on this date due to: ${holidayName}`
      };
    }

    // 6. Service Hours Verification (custom holiday hours override regular service hours)
    const dayOfWeek = getDayOfWeekWarsaw(data.reservation_date);
    const { data: serviceHour,error: hoursError } = await adminClient
      .from('service_hours')
      .select('open_time, close_time, is_closed')
      .eq('service_type', 'reservations')
      .eq('day_of_week', dayOfWeek)
      .maybeSingle();

    const reservationTimeMinutes = parseTimeToMinutes(data.reservation_time) ?? -1;

    if(holidayError || hoursError || (!serviceHour && !(holiday?.custom_open_time && holiday.custom_close_time))) return {success:false,error:data.source_language==='pl'?'Nie potwierdzono godzin otwarcia. Spróbuj ponownie.':'Cannot verify opening hours. Please try again.'};
    if (holiday && !holiday.is_closed && holiday.custom_open_time && holiday.custom_close_time) {
      if (!isTimeInWindow(reservationTimeMinutes, holiday.custom_open_time, holiday.custom_close_time)) {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? `Godziny świąteczne dla rezerwacji to: ${holiday.custom_open_time.substring(0, 5)} - ${holiday.custom_close_time.substring(0, 5)}`
            : `Holiday reservation hours are: ${holiday.custom_open_time.substring(0, 5)} - ${holiday.custom_close_time.substring(0, 5)}`
        };
      }
    } else if (serviceHour) {
      if (serviceHour.is_closed) {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? 'Restauracja jest zamknięta dla rezerwacji w ten dzień tygodnia.'
            : 'Reservations are closed on this day of the week.'
        };
      }

      if (!isTimeInWindow(reservationTimeMinutes, serviceHour.open_time, serviceHour.close_time)) {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? `Godziny rezerwacji to: ${serviceHour.open_time.substring(0, 5)} - ${serviceHour.close_time.substring(0, 5)}`
            : `Reservation hours are: ${serviceHour.open_time.substring(0, 5)} - ${serviceHour.close_time.substring(0, 5)}`
        };
      }
    }

    // 7. Sanitize Customer Notes / Special Requests
    const sanitizedNotes = data.customer_notes
      ? data.customer_notes.replace(/<[^>]*>/g, '') // strip HTML
      : null;

    const sanitizedOccasion = data.occasion
      ? data.occasion.replace(/<[^>]*>/g, '') // strip HTML
      : null;

    const combinedNotes = sanitizedOccasion
      ? (sanitizedNotes ? `${sanitizedNotes} (Occasion: ${sanitizedOccasion})` : `Occasion: ${sanitizedOccasion}`)
      : sanitizedNotes;

    // 8. Insert Reservation as pending using exact DST-safe UTC instants (+2h duration)
    const targetEndUtc = new Date(targetStartUtc.getTime() + 2 * 3600 * 1000);
    const startAt = targetStartUtc.toISOString();
    const endAt = targetEndUtc.toISOString();

    const userAgent = headersList.get('user-agent') || 'unknown';

    const insertOutcome = await executeWithReferenceRetry({
      generate: () => generateOrderReference({ kind: 'reservation' }),
      attempt: async (referenceCode) => {
        const { data: insertedRes, error } = await adminClient
          .from('reservations')
          .insert({
            reference_code: referenceCode,
            customer_name: data.customer_name,
            customer_email: data.customer_email,
            customer_phone: data.customer_phone,
            reservation_start_at: startAt,
            reservation_end_at: endAt,
            guests_count: data.guests_count,
            status: 'pending', // Strictly pending
            source: 'website',
            customer_notes: combinedNotes,
            consent_accepted_at: new Date().toISOString(),
            privacy_policy_version: data.privacy_policy_version,
            // Save metadata like source language & user-agent (no raw IP)
            admin_notes: `Language: ${data.source_language}. Browser: ${userAgent.substring(0, 100)}`,
            idempotency_key: data.idempotency_key || null
          })
          .select('id, reference_code, token')
          .single();

        if (isReferenceConflictError(error)) {
          return { result: { row: null, error }, retryReferenceConflict: true };
        }
        return { result: { row: insertedRes, error } };
      },
    });

    const newReservation = insertOutcome.row;
    const insertError = insertOutcome.error;

    if (insertError || !newReservation) {
      if (insertError?.code === '23505' && data.idempotency_key) {
        const { data: existingRes } = await adminClient
          .from('reservations')
          .select('id, reference_code, token')
          .eq('idempotency_key', data.idempotency_key)
          .maybeSingle();

        if (existingRes) {
          await rememberTracking(existingRes);
          return {
            success: true,
            id: existingRes.id,
            referenceCode: existingRes.reference_code,
            token: existingRes.token
          };
        }
      }

      console.error('Database insert error in createReservationRequestAction:', insertError);
      return {
        success: false,
        error: data.source_language === 'pl'
          ? 'Wystąpił błąd podczas zapisywania rezerwacji. Spróbuj ponownie.'
          : 'Failed to submit reservation. Please try again.'
      };
    }

    // Trigger transactional email & push notifications
    await sendReservationRequestReceivedCustomerEmail(newReservation.id);
    await sendReservationNewAdminEmail(newReservation.id);
    import('@/lib/push/dispatch-order-push')
      .then((m) => m.dispatchOrderPush(newReservation.id, 'reservation'))
      .catch(() => {});

    await rememberTracking(newReservation);
    return {
      success: true,
      id: newReservation.id,
      referenceCode: newReservation.reference_code,
      token: newReservation.token
    };

  } catch (err: any) {
    console.error('Server error in createReservationRequestAction:', err);
    return {
      success: false,
      error: err.message || 'An unexpected server error occurred.'
    };
  }
}
