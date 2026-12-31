'use server';

import {rememberTracking} from '@/lib/recent-tracking';
import { executeWithReferenceRetry, generateOrderReference, isReferenceConflictError } from '@/lib/tracking';
import { after } from 'next/server';
import crypto from 'crypto';
import { headers } from 'next/headers';
import { createAdminClient } from '@/lib/supabase/admin';
import {offerQuote} from '@/lib/orders/promotions'
import { orderRequestSchema } from '@/lib/validation/orders';
import { calculateOrderTotalServerSide } from '@/lib/orders/pricing';
import { isRateLimited, hashRateLimitIdentifier } from '@/lib/security/rate-limit';
import { sendOrderNewAdminEmail } from '@/lib/email/send-order-emails';
import { addDaysWarsaw, getDayOfWeekWarsaw, getWarsawParts, isTimeInWindow } from '@/lib/time/warsaw';

export async function createDineInOrderAction(rawData: any) {
  try {
    // 1. Validate fields with Zod
    const result = orderRequestSchema.safeParse(rawData);
    if (!result.success) {
      const errorMsg = result.error.errors[0]?.message || 'Invalid form data.';
      return { success: false, error: errorMsg };
    }
    const data = result.data;

    if (data.order_type !== 'dine_in') {
      return {
        success: false,
        error: data.source_language === 'pl'
          ? 'Nieprawidłowy typ zamówienia dla obsługi stolika.'
          : 'Invalid order type for dine-in.'
      };
    }

    if (data.payment_method !== 'cash_at_table' && data.payment_method !== 'card_at_table') {
      return {
        success: false,
        error: data.source_language === 'pl'
          ? 'Nieprawidłowa metoda płatności dla stolika. Dozwolone: gotówka lub karta.'
          : 'Invalid payment method for table ordering. Only cash or card allowed.'
      };
    }

    // 2. Rate limiting check (using hashed client IP)
    const headersList = await headers();
    const ip = headersList.get('x-forwarded-for')?.split(',')[0] || headersList.get('x-real-ip') || '127.0.0.1';
    const secret = process.env.ORDER_IP_HASH_SECRET;
    if (!secret) {
      console.error('ERROR: ORDER_IP_HASH_SECRET is missing in environment!');
      return {
        success: false,
        error: data.source_language === 'pl'
          ? 'Wystąpił błąd serwera. Spróbuj ponownie później.'
          : 'Server configuration error. Please try again later.'
      };
    }
    const rlTarget = `${ip}:${data.table_qr_token || 'table'}`;
    const ipHash = hashRateLimitIdentifier('order', secret, rlTarget);

    try {
      const rateCheck = await isRateLimited(ipHash, 'order', 25, 3600); // 25 requests per hour scoped per table QR + IP for shared restaurant Wi-Fi
      if (rateCheck.limited) {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? `Zbyt wiele prób złożenia zamówienia. Spróbuj ponownie za ${Math.ceil(rateCheck.retryAfterSeconds / 60)} min.`
            : `Too many order requests. Please try again in ${Math.ceil(rateCheck.retryAfterSeconds / 60)} min.`
        };
      }
    } catch (err) {
      return {
        success: false,
        error: data.source_language === 'pl'
          ? 'Wystąpił błąd weryfikacji żądania. Spróbuj ponownie później.'
          : 'Request verification failed. Please try again later.'
      };
    }

    const adminClient = createAdminClient();

    const nowParts = getWarsawParts();
    const todayLocalDate = nowParts.dateStr;
    const yesterdayLocalDate = addDaysWarsaw(todayLocalDate, -1);
    const dayOfWeek = getDayOfWeekWarsaw(todayLocalDate);
    const yesterdayDow = getDayOfWeekWarsaw(yesterdayLocalDate);

    const [{ data: opStatus,error: opError }, { data: table, error: tableError }, { data: holidays,error: holidayError }, { data: serviceHours,error: hoursError }] = await Promise.all([
      adminClient
        .from('operational_status')
        .select('dine_in_ordering_enabled, dine_in_status')
        .single(),
      adminClient
        .from('dining_tables')
        .select('id, table_number, is_active')
        .eq('qr_token', data.table_qr_token)
        .maybeSingle(),
      adminClient
        .from('holiday_closures')
        .select('id, date, title_pl, title_en, affected_service, is_closed, custom_open_time, custom_close_time')
        .in('date', [todayLocalDate, yesterdayLocalDate])
        .in('affected_service', ['all', 'dine_in']),
      adminClient
        .from('service_hours')
        .select('day_of_week, open_time, close_time, is_closed')
        .eq('service_type', 'dine_in')
        .in('day_of_week', [dayOfWeek, yesterdayDow]),
    ]);

    if(opError || holidayError || hoursError || !opStatus || !holidays || !serviceHours) return {success:false,error:data.source_language==='pl'?'Nie potwierdzono godzin otwarcia. Spróbuj ponownie.':'Cannot verify opening hours. Please try again.'};
    if (opStatus && (!opStatus.dine_in_ordering_enabled || opStatus.dine_in_status === 'closed')) {
      return {
        success: false,
        error: data.source_language === 'pl'
          ? 'Zamówienia przy stoliku są obecnie wyłączone.'
          : 'Table ordering is currently disabled.'
      };
    }

    // 4. Resolve table QR token

    if (tableError || !table) {
      return {
        success: false,
        error: data.source_language === 'pl'
          ? 'Nieprawidłowy kod QR stolika.'
          : 'Invalid table QR code.'
      };
    }

    if (!table.is_active) {
      return {
        success: false,
        error: data.source_language === 'pl'
          ? 'Ten stolik jest obecnie nieaktywny.'
          : 'This table is currently inactive.'
      };
    }

    // Holiday closures & service hours check (including custom hours & overnight carryover)
    const todayHoliday = (holidays || []).find((h: any) => h.date === todayLocalDate);
    const yesterdayHoliday = (holidays || []).find((h: any) => h.date === yesterdayLocalDate);

    if (todayHoliday?.is_closed) {
      const holidayName = data.source_language === 'pl' ? todayHoliday.title_pl : todayHoliday.title_en;
      return {
        success: false,
        error: data.source_language === 'pl'
          ? `Dziś nie przyjmujemy zamówień z powodu: ${holidayName}`
          : `Ordering is closed today due to: ${holidayName}`
      };
    }

    const todaySlots = (serviceHours || []).filter((h: any) => h.day_of_week === dayOfWeek);
    const yesterdaySlots = (serviceHours || []).filter((h: any) => h.day_of_week === yesterdayDow);
    const hasHolidayCustomHours = !!(todayHoliday && !todayHoliday.is_closed && todayHoliday.custom_open_time && todayHoliday.custom_close_time);

    const openViaHolidayHours = hasHolidayCustomHours && todayHoliday
      ? isTimeInWindow(nowParts.timeMinutes, todayHoliday.custom_open_time, todayHoliday.custom_close_time)
      : false;

    const openViaRegularHours = !hasHolidayCustomHours && (
      todaySlots.some((s: any) => !s.is_closed && isTimeInWindow(nowParts.timeMinutes, s.open_time, s.close_time))
    );

    const yesterdayCarryover = yesterdayHoliday
      ? (!yesterdayHoliday.is_closed && !!yesterdayHoliday.custom_open_time && !!yesterdayHoliday.custom_close_time &&
          isTimeInWindow(nowParts.timeMinutes, yesterdayHoliday.custom_open_time, yesterdayHoliday.custom_close_time, true))
      : yesterdaySlots.some((s: any) =>
          !s.is_closed && isTimeInWindow(nowParts.timeMinutes, s.open_time, s.close_time, true)
        );

    if (!openViaHolidayHours && !openViaRegularHours && !yesterdayCarryover) {
      if (hasHolidayCustomHours && todayHoliday) {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? `Godziny świąteczne przy stoliku to: ${todayHoliday.custom_open_time.substring(0, 5)} - ${todayHoliday.custom_close_time.substring(0, 5)}`
            : `Holiday table ordering hours are: ${todayHoliday.custom_open_time.substring(0, 5)} - ${todayHoliday.custom_close_time.substring(0, 5)}`
        };
      }
      const activeTodaySlot = todaySlots.find((s: any) => !s.is_closed);
      if (!activeTodaySlot) {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? 'Restauracja jest dziś zamknięta dla zamówień przy stoliku.'
            : 'The restaurant is closed for dine-in ordering today.'
        };
      }
      if (activeTodaySlot) {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? `Zamówienia przy stoliku przyjmujemy w godzinach: ${activeTodaySlot.open_time.substring(0, 5)} - ${activeTodaySlot.close_time.substring(0, 5)}`
            : `Table ordering is available between: ${activeTodaySlot.open_time.substring(0, 5)} - ${activeTodaySlot.close_time.substring(0, 5)}`
        };
      }
    }

    // 6. Manage Active Table Session
    const { data: tableSessionId, error: visitError } = await adminClient.rpc('join_dining_visit', {
      p_table: table.id, p_token: data.table_qr_token,
      p_expected: data.table_session_id || null, p_name: data.customer_name
    });
    if (visitError || !tableSessionId) return { success: false, error: data.source_language === 'pl'
      ? 'Sprawdź sesję stolika. Zeskanuj kod ponownie.' : 'Check your table session. Please scan the QR code again.' };

    // 7. Server-side Pricing Recalculation
    const pricingResult = await calculateOrderTotalServerSide(
      data.items.map(i => ({ menu_item_id: i.menu_item_id, quantity: i.quantity })),
      'dine_in',
      null
    );

    const offer = await offerQuote(data.items,'qr',null,data.promo_code,0)
    if ((data.promo_expected!==undefined&&data.promo_expected!==offer.discount)||(data.promo_code&&!offer.discount))
      return {success:false,error:data.source_language==='pl'?'Oferta uległa zmianie. Sprawdź koszyk.':'The offer has changed. Check your basket and try again.'}
    const finalAmount=(Math.round(pricingResult.itemsSubtotal*100)-offer.discount)/100
    const sanitizedCustomerNotes = data.customer_notes
      ? data.customer_notes.replace(/<[^>]*>/g, '')
      : null;

    const userAgent = headersList.get('user-agent') || 'unknown';
    const nowStr = new Date().toISOString();

    // 8. Insert order (Auto-Approved for Dine-In)
    const orderInsertPayload: Record<string, any> = {
      customer_name: data.customer_name,
      customer_email: data.customer_email || null,
      customer_phone: data.customer_phone || null,
      order_type: 'dine_in',
      status: 'approved', // Auto-approved
      payment_status: 'pending',
      payment_method: data.payment_method,
      customer_notes: sanitizedCustomerNotes,
      items_subtotal: pricingResult.itemsSubtotal,
      packaging_total: 0.00,
      delivery_fee: 0.00,
      discount_total:offer.discount/100,
      total_amount: finalAmount,
      table_id: table.id,
      table_session_id: tableSessionId,
      customer_language: data.source_language,
      approved_at: nowStr,
      admin_notes: `Table ordering from Table ${table.table_number}. Browser: ${userAgent.substring(0, 100)}`,
      idempotency_key: data.idempotency_key || null
    };

    const orderItemsPayload = data.items.map(item => {
      const snap = pricingResult.dbItemsSnapshots[item.menu_item_id];
      const itemNote = item.customer_notes ? item.customer_notes.replace(/<[^>]*>/g, '') : null;
      return {
        menu_item_id: item.menu_item_id,
        item_name_pl: snap.name_pl,
        item_name_en: snap.name_en,
        unit_price: snap.priceGrosz / 100,
        quantity: item.quantity,
        line_total: (snap.priceGrosz * item.quantity) / 100,
        customer_notes: itemNote,
        allergens_snapshot: snap.allergens,
        spice_level_snapshot: snap.spiciness
      };
    });

    let newOrder: { id: string; reference_code: string; token: string } | null = null;
    const outcome = await executeWithReferenceRetry<{
      order: { id: string; reference_code: string; token: string } | null;
      earlyReturn: any;
    }>({
      generate: () =>
        generateOrderReference({ kind: 'order', orderType: 'dine_in', source: 'qr' }),
      attempt: async (referenceCode) => {
        const payloadWithRef = { ...orderInsertPayload, reference_code: referenceCode };
        const { data: rpcOrder, error: rpcError } = offer.id ? await adminClient.rpc('promotion_checkout',{p_order:payloadWithRef,p_items:orderItemsPayload,p_code:data.promo_code||'',p_promo:offer.id}) : await adminClient.rpc('create_order_atomic', {
          p_order: payloadWithRef,
          p_items: orderItemsPayload,
          p_charges: []
        });

        if (!rpcError && rpcOrder) {
          return {
            result: { order: (Array.isArray(rpcOrder) ? rpcOrder[0] : rpcOrder) as { id: string; reference_code: string; token: string }, earlyReturn: null as any },
          };
        }

        if (isReferenceConflictError(rpcError)) {
          return { result: { order: null, earlyReturn: null }, retryReferenceConflict: true };
        }

        if (!offer.id && (rpcError?.code === 'PGRST202' || rpcError?.message?.includes('create_order_atomic'))) {
          const { data: insertedOrder, error: orderError } = await adminClient
            .from('orders')
            .insert(payloadWithRef)
            .select('id, reference_code, token')
            .single();

          if (isReferenceConflictError(orderError)) {
            return { result: { order: null, earlyReturn: null }, retryReferenceConflict: true };
          }

          if (orderError || !insertedOrder) {
            if (orderError?.message.includes('Bill requested')) return { result: { order: null, earlyReturn: {success:false,error:data.source_language==='pl'
              ? 'Poproś kelnera o wznowienie zamówień.' : 'A bill was requested. Ask staff to reopen ordering.'} } };
            if (orderError?.code === '23505' && data.idempotency_key) {
              const { data: existingOrder } = await adminClient
                .from('orders')
                .select('id, reference_code, token, items_subtotal, total_amount, order_type')
                .eq('idempotency_key', data.idempotency_key)
                .maybeSingle();

              if (existingOrder) {
                await rememberTracking(existingOrder);
                return {
                  result: {
                    order: null,
                    earlyReturn: {
                      success: true,
                      id: existingOrder.id, tableSessionId,
                      referenceCode: existingOrder.reference_code,
                      token: existingOrder.token,
                      itemsSubtotal: Number(existingOrder.items_subtotal),
                      packagingTotal: 0,
                      deliveryFee: 0,
                      totalAmount: Number(existingOrder.total_amount),
                      orderType: existingOrder.order_type,
                      deliveryZoneAction: null
                    }
                  }
                };
              }
            }

            console.error('Database dine-in order insert error:', orderError);
            return {
              result: {
                order: null,
                earlyReturn: {
                  success: false,
                  error: data.source_language === 'pl'
                    ? 'Błąd podczas zapisywania zamówienia. Spróbuj ponownie.'
                    : 'Failed to save order. Please try again.'
                }
              }
            };
          }

          const { error: itemsError } = await adminClient
            .from('order_items')
            .insert(orderItemsPayload.map(item => ({ ...item, order_id: insertedOrder.id })));

          if (itemsError) {
            console.error('Database order items insert error:', itemsError);
            await adminClient.from('orders').delete().eq('id', insertedOrder.id);
            return {
              result: {
                order: null,
                earlyReturn: {
                  success: false,
                  error: data.source_language === 'pl'
                    ? 'Błąd podczas zapisywania pozycji zamówienia.'
                    : 'Failed to save order items.'
                }
              }
            };
          }
          return { result: { order: insertedOrder, earlyReturn: null } };
        }

        if (rpcError?.message?.includes('Bill requested')) return { result: { order: null, earlyReturn: {success:false,error:data.source_language==='pl'
          ? 'Poproś kelnera o wznowienie zamówień.' : 'A bill was requested. Ask staff to reopen ordering.'} } };
        console.error('Database dine-in atomic order error:', rpcError);
        return {
          result: {
            order: null,
            earlyReturn: {
              success: false,
              error: data.source_language === 'pl'
                ? 'Błąd podczas zapisywania zamówienia. Spróbuj ponownie.'
                : 'Failed to save order. Please try again.'
            }
          }
        };
      }
    });

    if (outcome.earlyReturn) {
      return outcome.earlyReturn;
    }
    newOrder = outcome.order;

    if (!newOrder) {
      return {
        success: false,
        error: data.source_language === 'pl'
          ? 'Błąd podczas zapisywania zamówienia. Spróbuj ponownie.'
          : 'Failed to save order. Please try again.'
      };
    }

    // Prices and items are committed. Let Next keep these independent tasks alive
    // after returning the receipt instead of holding checkout open for providers.
    after(async () => {
      const results = await Promise.allSettled([
        sendOrderNewAdminEmail(newOrder.id),
        import('@/lib/push/dispatch-order-push').then(m => m.dispatchOrderPush(newOrder.id, 'approved-kds')),
      ]);
      for (const result of results) {
        if (result.status === 'rejected') console.error('Order follow-up failed', result.reason);
      }
    });

    await rememberTracking(newOrder);
    return {
      success: true,
      id: newOrder.id,
      referenceCode: newOrder.reference_code,
      token: newOrder.token,
      itemsSubtotal: pricingResult.itemsSubtotal,
      totalAmount: finalAmount,
      orderType: 'dine_in',
      tableNumber: table.table_number,
      tableSessionId
    };

  } catch (err: any) {
    console.error('Server error in createDineInOrderAction:', err);
    return {
      success: false,
      error: err.message || 'An unexpected server error occurred.'
    };
  }
}
