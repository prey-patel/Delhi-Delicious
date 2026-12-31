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
import { z } from 'zod';
import { calculateDeliveryDistance } from '@/lib/delivery/distance';

import { isRateLimited, hashRateLimitIdentifier } from '@/lib/security/rate-limit';
import { addDaysWarsaw, getDayOfWeekWarsaw, getWarsawParts, isTimeInWindow } from '@/lib/time/warsaw';
import {
  sendOrderRequestReceivedCustomerEmail,
  sendOrderNewAdminEmail
} from '@/lib/email/send-order-emails';

import {freshOrder} from '@/lib/orders/offline';

import {measure} from '@/lib/orders/telemetry';
export async function createOrderRequestAction(rawData: any) {
  return measure('checkout',()=>submitOrder(rawData),r=>!r.success);
}
async function submitOrder(rawData:any){
  try {
    // 1. Validate fields with Zod
    const result = orderRequestSchema.safeParse(rawData);
    if (!result.success) {
      const errorMsg = result.error.errors[0]?.message || 'Invalid form data.';
      return {
        success: false,
        error: errorMsg
      };
    }
    const data = result.data;

    // Reject mismatched order_type and payment_method server-side
    if (data.order_type === 'takeaway') {
      if (data.payment_method !== 'cash_on_pickup' && data.payment_method !== 'card_on_pickup') {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? 'Nieprawidłowa metoda płatności dla odbioru osobistego. Dozwolone: gotówka lub karta przy odbiorze.'
            : 'Invalid payment method for takeaway. Only cash or card on pickup allowed.'
        };
      }
    } else if (data.order_type === 'delivery') {
      if (data.payment_method !== 'cash_on_delivery' && data.payment_method !== 'card_on_delivery') {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? 'Nieprawidłowa metoda płatności dla dostawy. Dozwolone: gotówka lub karta przy dostawie.'
            : 'Invalid payment method for delivery. Only cash or card on delivery allowed.'
        };
      }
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
    const ipHash = hashRateLimitIdentifier('order', secret, ip);

    try {
      const rateCheck = await isRateLimited(ipHash, 'order', 12, 3600);
      if (rateCheck.limited) {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? `Zbyt wiele prób złożenia zamówienia. Spróbuj ponownie za ${Math.ceil(rateCheck.retryAfterSeconds / 60)} min.`
            : `Too many order requests. Please try again in ${Math.ceil(rateCheck.retryAfterSeconds / 60)} min.`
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

    const nowParts = getWarsawParts();
    const todayLocalDate = nowParts.dateStr;
    const yesterdayLocalDate = addDaysWarsaw(todayLocalDate, -1);
    const dayOfWeek = getDayOfWeekWarsaw(todayLocalDate);
    const yesterdayDow = getDayOfWeekWarsaw(yesterdayLocalDate);

    const [{ data: opStatus,error: opError }, { data: holidays,error: holidayError }, { data: serviceHours,error: hoursError }] = await Promise.all([
      adminClient
        .from('operational_status')
        .select('delivery_enabled, takeaway_enabled')
        .single(),
      adminClient
        .from('holiday_closures')
        .select('id, date, title_pl, title_en, affected_service, is_closed, custom_open_time, custom_close_time')
        .in('date', [todayLocalDate, yesterdayLocalDate])
        .in('affected_service', ['all', data.order_type]),
      adminClient
        .from('service_hours')
        .select('day_of_week, open_time, close_time, is_closed')
        .eq('service_type', data.order_type)
        .in('day_of_week', [dayOfWeek, yesterdayDow]),
    ]);

    if(opError || holidayError || hoursError || !opStatus || !holidays || !serviceHours) return {success:false,error:data.source_language==='pl'?'Nie potwierdzono godzin otwarcia. Spróbuj ponownie.':'Cannot verify opening hours. Please try again.'};
    if (opStatus) {
      if (data.order_type === 'delivery' && !opStatus.delivery_enabled) {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? 'Dostawa online jest obecnie wyłączona.'
            : 'Online delivery is currently disabled.'
        };
      }
      if (data.order_type === 'takeaway' && !opStatus.takeaway_enabled) {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? 'Zamówienia na wynos są obecnie wyłączone.'
            : 'Takeaway orders are currently disabled.'
        };
      }
    }

    // Holiday closures & service hours check (including custom holiday hours & overnight carryover)
    const todayHoliday = (holidays || []).find((h: any) => h.date === todayLocalDate);
    const yesterdayHoliday = (holidays || []).find((h: any) => h.date === yesterdayLocalDate);

    if (todayHoliday?.is_closed) {
      const holidayName = data.source_language === 'pl' ? todayHoliday.title_pl : todayHoliday.title_en;
      return {
        success: false,
        error: data.source_language === 'pl'
          ? `Zamówienia są dziś wyłączone z powodu: ${holidayName}`
          : `Ordering is closed today due to: ${holidayName}`
      };
    }

    const todaySlots = (serviceHours || []).filter((h: any) => h.day_of_week === dayOfWeek);
    const yesterdaySlots = (serviceHours || []).filter((h: any) => h.day_of_week === yesterdayDow);

    const openViaHolidayHours = todayHoliday && !todayHoliday.is_closed && todayHoliday.custom_open_time && todayHoliday.custom_close_time
      ? isTimeInWindow(nowParts.timeMinutes, todayHoliday.custom_open_time, todayHoliday.custom_close_time)
      : false;

    const hasHolidayCustomHours = !!(todayHoliday && !todayHoliday.is_closed && todayHoliday.custom_open_time && todayHoliday.custom_close_time);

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
            ? `Godziny świąteczne dla zamówień to: ${todayHoliday.custom_open_time.substring(0, 5)} - ${todayHoliday.custom_close_time.substring(0, 5)}`
            : `Holiday ordering hours are: ${todayHoliday.custom_open_time.substring(0, 5)} - ${todayHoliday.custom_close_time.substring(0, 5)}`
        };
      }
      const activeTodaySlot = todaySlots.find((s: any) => !s.is_closed);
      if (!activeTodaySlot) {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? 'Restauracja jest dziś zamknięta dla tego typu zamówień.'
            : 'The restaurant is closed for this order type today.'
        };
      }
      if (activeTodaySlot) {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? `Godziny przyjmowania zamówień to: ${activeTodaySlot.open_time.substring(0, 5)} - ${activeTodaySlot.close_time.substring(0, 5)}`
            : `Order hours are: ${activeTodaySlot.open_time.substring(0, 5)} - ${activeTodaySlot.close_time.substring(0, 5)}`
        };
      }
    }

    // 5. Server-side Pricing Recalculation (with real delivery fee when address is provided)
    const deliveryAddressInput = data.order_type === 'delivery' && data.delivery_address
      ? {
          street: data.delivery_address,
          postalCode: data.delivery_postal_code ?? null,
          city: data.delivery_city ?? null,
        }
      : null;

    const [pricingResult, { data: minOrderSetting,error:minOrderError }] = await Promise.all([
      measure('pricing',()=>calculateOrderTotalServerSide(
        data.items.map(i => ({ menu_item_id: i.menu_item_id, quantity: i.quantity })),
        data.order_type,
        deliveryAddressInput,
        data.route_proof
      )),
      data.order_type === 'delivery'
        ? adminClient.from('system_settings').select('value').eq('key', 'delivery_minimum_order_value').maybeSingle()
        : { data: null,error:null }
    ]);

    const offer = await offerQuote(data.items,data.order_type,data.customer_phone,data.promo_code,pricingResult.deliveryFee)
    if ((data.promo_expected!==undefined&&data.promo_expected!==offer.discount)||(data.promo_code&&!offer.discount))
      return {success:false,error:data.source_language==='pl'?'Oferta uległa zmianie. Sprawdź koszyk.':'The offer has changed. Check your basket and try again.'}
    const finalAmount=(Math.round(pricingResult.totalAmount*100)-offer.discount)/100
    if(minOrderError)throw Error("Minimum order setting unavailable");
    if ((data.offline_created_at !== undefined || data.expected_total_grosz !== undefined) &&
        (!freshOrder(data.offline_created_at ?? 0,data.expected_total_grosz ?? -1) ||
          data.expected_total_grosz !== Math.round(finalAmount * 100))) {
      return {success:false,error:data.source_language==='pl'?'Zamówienie wygasło lub cena uległa zmianie. Sprawdź koszyk.':'Order expired or price changed. Review your basket.'};
    }
    if (data.order_type === 'delivery' && !pricingResult.isDeliveryFeeCalculated) {
      return {success:false,error:data.source_language==='pl'
        ? 'Nie udało się potwierdzić kosztu dostawy. Wybierz odbiór lub zadzwoń do restauracji.'
        : 'Delivery cost could not be confirmed. Choose pickup or call the restaurant.'};
    }

    // 5.5 Block delivery if the matched zone has action='block'
    if (data.order_type === 'delivery' && pricingResult.deliveryZoneAction !== 'allow') {
      return {
        success: false,
        error: data.source_language === 'pl'
          ? 'Twój adres znajduje się poza zasięgiem dostawy. Skontaktuj się z restauracją.'
          : 'Your address is outside our delivery area. Please contact the restaurant.'
      };
    }

    // 5.6 Minimum Order Value for Delivery Validation
    if (data.order_type === 'delivery') {
      const minOrderValue = minOrderSetting?.value !== undefined && minOrderSetting?.value !== null
        ? Number(minOrderSetting.value)
        : 0;

      if (pricingResult.itemsSubtotal < minOrderValue) {
        return {
          success: false,
          error: data.source_language === 'pl'
            ? `Wartość produktów w koszyku (${pricingResult.itemsSubtotal.toFixed(2)} PLN) jest mniejsza niż wymagana minimalna wartość zamówienia dla dostawy (${minOrderValue.toFixed(2)} PLN, wyłączając koszt dostawy).`
            : `The subtotal of products in the basket (${pricingResult.itemsSubtotal.toFixed(2)} PLN) is below the minimum required order value for delivery (${minOrderValue.toFixed(2)} PLN, excluding delivery charge).`
        };
      }
    }

    // Sanitize note fields
    const sanitizedCustomerNotes = data.customer_notes
      ? data.customer_notes.replace(/<[^>]*>/g, '')
      : null;

    const userAgent = headersList.get('user-agent') || 'unknown';

    // 6. Insert order as pending (using service role to bypass insert block)
    const orderInsertPayload: Record<string, any> = {
      customer_name: data.customer_name,
      customer_email: data.customer_email,
      customer_phone: data.customer_phone,
      order_type: data.order_type,
      status: 'pending', // Strictly pending
      payment_status: 'pending', // Strictly pending
      payment_method: data.payment_method,
      customer_notes: sanitizedCustomerNotes,
      // Save database-calculated totals (delivery fee is real when address was geocoded)
      items_subtotal: pricingResult.itemsSubtotal,
      packaging_total: pricingResult.packagingTotal,
      delivery_fee: pricingResult.deliveryFee,
      discount_total:offer.discount/100,
      total_amount: finalAmount,
      route_distance_km: pricingResult.deliveryDistanceKm ?? null,
      route_duration_car_minutes: pricingResult.deliveryDurationMinutes ?? null,
      route_provider: pricingResult.isDeliveryFeeCalculated
            ? 'google_routes_v2'
            : 'unresolved',
      geocoding_status: pricingResult.isDeliveryFeeCalculated ? 'success' : 'pending',
      delivery_zone_action: pricingResult.deliveryZoneAction || (data.order_type === 'delivery' ? 'contact' : 'allow'),
      customer_language: data.source_language,
      admin_notes: `Browser: ${userAgent.substring(0, 100)}`,
      idempotency_key: data.idempotency_key || null
    };

    if (data.order_type === 'delivery') {
      orderInsertPayload.delivery_address = data.delivery_address;
      orderInsertPayload.delivery_postal_code = data.delivery_postal_code;
      orderInsertPayload.delivery_city = data.delivery_city;
      orderInsertPayload.delivery_geocoding_status = 'not_attempted';
    }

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
        generateOrderReference({ kind: 'order', orderType: data.order_type, source: 'website' }),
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
          const fallbackOrderPayload: Record<string, any> = { ...payloadWithRef };
          delete fallbackOrderPayload.delivery_zone_action;
          const { data: insertedOrder, error: orderError } = await adminClient
            .from('orders')
            .insert(fallbackOrderPayload)
            .select('id, reference_code, token')
            .single();

          if (isReferenceConflictError(orderError)) {
            return { result: { order: null, earlyReturn: null }, retryReferenceConflict: true };
          }

          if (orderError || !insertedOrder) {
            if (orderError?.code === '23505' && data.idempotency_key) {
              const { data: existingOrder } = await adminClient
                .from('orders')
                .select('id, reference_code, token, items_subtotal, packaging_total, delivery_fee, total_amount, order_type')
                .eq('idempotency_key', data.idempotency_key)
                .maybeSingle();

              if (existingOrder) {
                await rememberTracking(existingOrder);
                return {
                  result: {
                    order: null,
                    earlyReturn: {
                      success: true,
                      id: existingOrder.id,
                      referenceCode: existingOrder.reference_code,
                      token: existingOrder.token,
                      itemsSubtotal: Number(existingOrder.items_subtotal),
                      packagingTotal: Number(existingOrder.packaging_total),
                      deliveryFee: Number(existingOrder.delivery_fee),
                      totalAmount: Number(existingOrder.total_amount),
                      orderType: existingOrder.order_type,
                      deliveryZoneAction: pricingResult.deliveryZoneAction
                    }
                  }
                };
              }
            }

            console.error('Database order insert error:', orderError);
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

        console.error('Database atomic order creation error:', rpcError);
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
        sendOrderRequestReceivedCustomerEmail(newOrder.id),
        sendOrderNewAdminEmail(newOrder.id),
        import('@/lib/push/dispatch-order-push').then(m => m.dispatchOrderPush(newOrder.id, 'pending-admin')),
        data.order_type === 'delivery' ? calculateDeliveryDistance(newOrder.id, pricingResult.pricedRoute) : Promise.resolve(),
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
      packagingTotal: pricingResult.packagingTotal,
      deliveryFee: pricingResult.deliveryFee,
      totalAmount: finalAmount,
      orderType: data.order_type,
      deliveryZoneAction: pricingResult.deliveryZoneAction
    };

  } catch (err: any) {
    console.error('Server error in createOrderRequestAction:', err);
    return {
      success: false,
      error: err.message || 'An unexpected server error occurred.'
    };
  }
}

const reviewSchema = z.object({
  orderId: z.string().uuid(),
  orderToken: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(1000).optional().or(z.literal('')),
});

export async function submitOrderReviewAction(rawData: any, lang: 'pl' | 'en') {
  try {
    const result = reviewSchema.safeParse(rawData);
    if (!result.success) {
      return {
        success: false,
        error: lang === 'pl' ? 'Nieprawidłowe dane oceny.' : 'Invalid review data.'
      };
    }

    const { orderId, orderToken, rating, comment } = result.data;

    // Rate limiting check using lookup rate limiter
    const headersList = await headers();
    const ip = headersList.get('x-forwarded-for')?.split(',')[0] || headersList.get('x-real-ip') || '127.0.0.1';
    const secret = process.env.ORDER_IP_HASH_SECRET;
    if (!secret) {
      console.error('ERROR: ORDER_IP_HASH_SECRET is missing in environment!');
      return {
        success: false,
        error: lang === 'pl'
          ? 'Wystąpił błąd konfiguracji serwera. Spróbuj ponownie później.'
          : 'Server configuration error. Please try again later.'
      };
    }
    const ipHash = hashRateLimitIdentifier('review', secret, ip);
    const rateCheck = await isRateLimited(ipHash, 'review', 10, 3600);
    if (rateCheck.limited) {
      return {
        success: false,
        error: lang === 'pl' 
          ? `Zbyt wiele żądań. Spróbuj ponownie za ${rateCheck.retryAfterSeconds} sekund.`
          : `Rate limit exceeded. Please try again in ${rateCheck.retryAfterSeconds} seconds.`
      };
    }

    const adminClient = createAdminClient();

    // Verify order exists, has correct token, and is completed (delivered, picked_up, completed)
    const { data: order, error: orderErr } = await adminClient
      .from('orders')
      .select('id, status')
      .eq('id', orderId)
      .eq('token', orderToken)
      .maybeSingle();

    if (orderErr || !order) {
      return {
        success: false,
        error: lang === 'pl' ? 'Zamówienie nie zostało znalezione.' : 'Order not found.'
      };
    }

    const completedStatuses = ['delivered', 'picked_up', 'completed'];
    if (!completedStatuses.includes(order.status)) {
      return {
        success: false,
        error: lang === 'pl' 
          ? 'Możesz ocenić tylko dostarczone lub odebrane zamówienia.' 
          : 'You can only review delivered or completed orders.'
      };
    }

    // Check if review already exists
    const { data: existingReview } = await adminClient
      .from('reviews')
      .select('id')
      .eq('order_id', orderId)
      .maybeSingle();

    if (existingReview) {
      return {
        success: false,
        error: lang === 'pl' ? 'To zamówienie zostało już ocenione.' : 'This order has already been reviewed.'
      };
    }

    // Insert review
    const { error: insertErr } = await adminClient
      .from('reviews')
      .insert({
        order_id: orderId,
        rating,
        comment: comment || null
      });

    if (insertErr) {
      console.error('Error inserting review:', insertErr);
      return {
        success: false,
        error: lang === 'pl' ? 'Wystąpił błąd podczas zapisywania oceny.' : 'Failed to save review.'
      };
    }

    return {
      success: true
    };
  } catch (err: any) {
    console.error('Error in submitOrderReviewAction:', err);
    return {
      success: false,
      error: err.message || 'An unexpected error occurred.'
    };
  }
}

