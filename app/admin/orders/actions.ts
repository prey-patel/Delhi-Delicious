'use server';

import { after } from 'next/server';

import { revalidatePath } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  sendOrderApprovedCustomerEmail,
  sendOrderRejectedCustomerEmail,
  sendOrderReadyForPickupCustomerEmail,
  sendOrderDeliveredCustomerEmail
} from '@/lib/email/send-order-emails';
import { validateAdminAccess, requirePermission } from '@/lib/auth/guards';

/**
 * Helper to fetch an order by ID.
 */
async function getOrder(supabase: any, id: string) {
  const { data, error } = await supabase
    .from('orders')
    .select('id, status, order_type, payment_status, payment_method, estimated_time, approved_at, assigned_driver_id')
    .eq('id', id)
    .single();

  if (error || !data) {
    throw new Error('Order not found');
  }

  return data;
}

/**
 * Sanitizes input text by removing HTML tags.
 */
function sanitizeInput(text: string | null | undefined): string | null {
  if (!text) return null;
  return text.replace(/<[^>]*>/g, '').trim();
}

export async function confirmOrderAction(id: string, etaMinutes: number) {
  try {
    await validateAdminAccess('orders');
    const supabase = createAdminClient();

    const order = await getOrder(supabase, id);

    if (order.status === 'approved') {
      return { success: true };
    }

    if (order.status !== 'pending') {
      throw new Error(`Cannot confirm order from status: ${order.status}`);
    }

    if (etaMinutes <= 0 || etaMinutes > 360) {
      throw new Error('Please select a valid estimated duration (between 1 and 360 minutes)');
    }

    const now = new Date();
    const estimatedTime = new Date(now.getTime() + etaMinutes * 60000);

    const { data: updatedRow, error: updateError } = await supabase
      .from('orders')
      .update({
        status: 'approved', // database confirm status is 'approved'
        estimated_time: estimatedTime.toISOString(),
        approved_at: now.toISOString(),
        updated_at: now.toISOString()
      })
      .eq('id', id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();

    if (updateError) {
      console.error('Database update failed in confirmOrderAction:', updateError);
      throw new Error('Failed to update order status in database');
    }

    if (!updatedRow) {
      return { success: false, error: 'Order status changed concurrently. Please refresh.' };
    }

    // Trigger customer email notification & cross-device alarm synchronization
    after(async () => { await sendOrderApprovedCustomerEmail(id); });

    after(async () => {
      const push = await import('@/lib/push/dispatch-order-push').catch(() => null);
      await push?.dispatchOrderAcknowledged?.(id, ['pending-admin']);
      await push?.dispatchOrderPush?.(id, 'approved-kds');
    });

    revalidatePath('/[locale]/order/status', 'layout');
    revalidatePath('/admin/orders', 'layout');
    revalidatePath('/admin/kds', 'layout');
    return { success: true };
  } catch (err: any) {
    console.error('Failed to confirm order:', err);
    return { success: false, error: err.message || 'Server error occurred.' };
  }
}


export async function rejectOrderAction(id: string, reason?: string | null) {
  try {
    await validateAdminAccess('orders');
    const supabase = createAdminClient();

    const order = await getOrder(supabase, id);

    if (order.status === 'rejected') {
      return { success: true };
    }

    if (order.status !== 'pending') {
      throw new Error(`Cannot reject order from status: ${order.status}`);
    }

    const sanitizedReason = sanitizeInput(reason);

    const { data: updatedRow, error: updateError } = await supabase
      .from('orders')
      .update({
        status: 'rejected',
        rejection_reason: sanitizedReason,
        updated_at: new Date().toISOString()
      })
      .eq('id', id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();

    if (updateError) {
      console.error('Database update failed in rejectOrderAction:', updateError);
      throw new Error('Failed to reject order');
    }

    if (!updatedRow) {
      return { success: false, error: 'Order status changed concurrently. Please refresh.' };
    }

    // Trigger customer email notification
    after(async () => { await sendOrderRejectedCustomerEmail(id); });
    after(async () => {
      const push = await import('@/lib/push/dispatch-order-push').catch(() => null);
      await push?.dispatchOrderAcknowledged?.(id, ['pending-admin']);
    });

    revalidatePath('/[locale]/order/status', 'layout');
    revalidatePath('/admin/orders', 'layout');
    revalidatePath('/admin/kds', 'layout');
    return { success: true };
  } catch (err: any) {
    console.error('Failed to reject order:', err);
    return { success: false, error: err.message || 'Server error occurred.' };
  }
}


export async function cancelOrderAction(id: string, reason?: string | null) {
  try {
    await validateAdminAccess('orders');
    const supabase = createAdminClient();

    const order = await getOrder(supabase, id);

    if (order.status === 'cancelled') {
      return { success: true };
    }

    const allowedStatuses = ['pending', 'approved', 'preparing'];
    if (!allowedStatuses.includes(order.status)) {
      throw new Error(`Cannot cancel order from status: ${order.status}`);
    }

    const sanitizedReason = sanitizeInput(reason);

    const { data: updatedRow, error: updateError } = await supabase
      .from('orders')
      .update({
        status: 'cancelled',
        cancellation_reason: sanitizedReason,
        updated_at: new Date().toISOString()
      })
      .eq('id', id)
      .in('status', allowedStatuses)
      .select('id')
      .maybeSingle();

    if (updateError) {
      console.error('Database update failed in cancelOrderAction:', updateError);
      throw new Error('Failed to cancel order');
    }

    if (!updatedRow) {
      return { success: false, error: 'Order status changed concurrently. Please refresh.' };
    }

    after(async () => {
      const push = await import('@/lib/push/dispatch-order-push').catch(() => null);
      await push?.dispatchOrderAcknowledged?.(id, ['pending-admin', 'approved-kds', 'delivery-ready']);
    });

    revalidatePath('/[locale]/order/status', 'layout');
    revalidatePath('/admin/orders', 'layout');
    revalidatePath('/admin/kds', 'layout');
    revalidatePath('/admin/delivery', 'layout');
    return { success: true };
  } catch (err: any) {
    console.error('Failed to cancel order:', err);
    return { success: false, error: err.message || 'Server error occurred.' };
  }
}

export async function markOrderReadyAction(id: string) {
  try {
    await validateAdminAccess('orders');
    const supabase = createAdminClient();

    const order = await getOrder(supabase, id);

    // Both takeaway and delivery orders go to ready_for_pickup
    // Delivery orders will be transitioned to out_for_delivery via acceptDeliveryAction
    if (order.status === 'ready_for_pickup') {
      return { success: true };
    }

    const allowedStatuses = ['approved', 'preparing'];
    if (!allowedStatuses.includes(order.status)) {
      throw new Error(`Cannot mark order ready from status: ${order.status}`);
    }

    const now = new Date().toISOString();

    const { data: updatedRow, error: updateError } = await supabase
      .from('orders')
      .update({
        status: 'ready_for_pickup',
        ready_at: now,
        updated_at: now
      })
      .eq('id', id)
      .in('status', allowedStatuses)
      .select('id')
      .maybeSingle();

    if (updateError) {
      console.error('Database update failed in markOrderReadyAction:', updateError);
      throw new Error('Failed to update order status');
    }

    if (!updatedRow) {
      return { success: false, error: 'Order status changed concurrently. Please refresh.' };
    }

    if (order.order_type === 'takeaway') {
      after(async () => { await sendOrderReadyForPickupCustomerEmail(id); });
    }

    after(async () => {
      const push = await import('@/lib/push/dispatch-order-push').catch(() => null);
      await push?.dispatchOrderAcknowledged?.(id, ['approved-kds']);
      if (order.order_type === 'delivery') {
        await push?.dispatchOrderPush?.(id, 'delivery-ready');
      }
    });

    revalidatePath('/[locale]/order/status', 'layout');
    revalidatePath('/admin/orders', 'layout');
    revalidatePath('/admin/delivery', 'layout');
    revalidatePath('/admin/kds', 'layout');
    return { success: true };
  } catch (err: any) {
    console.error('Failed to mark order ready:', err);
    return { success: false, error: err.message || 'Server error occurred.' };
  }
}


/**
 * Accept a delivery order for dispatch.
 * Transition: ready_for_pickup → out_for_delivery
 * Only for delivery order_type. Used by delivery drivers/staff.
 */
export async function acceptDeliveryAction(id: string) {
  try {
    const actor = await requirePermission('drive','dispatch');
    const supabase = createAdminClient();

    const order = await getOrder(supabase, id);
    if (order.order_type!=='delivery' && !actor.permissions.includes('orders')) throw Error('Unauthorized');
    const scoped = order.order_type==='delivery' && !actor.permissions.includes('dispatch') && !actor.permissions.includes('orders');
    if (scoped && (order.order_type !== 'delivery' || order.assigned_driver_id !== actor.userId)) throw Error('Unauthorized');

    if (order.status === 'out_for_delivery') {
      return { success: true };
    }

    if (order.status !== 'ready_for_pickup') {
      return { success: false, error: `Cannot dispatch order from status: ${order.status}. Order must be ready for pickup first.` };
    }

    if (order.order_type !== 'delivery') {
      return { success: false, error: 'Only delivery orders can be dispatched.' };
    }

    const now = new Date().toISOString();

    const { data: updatedRow, error: updateError } = await supabase
      .from('orders')
      .update({
        status: 'out_for_delivery',
        dispatched_at: now,
        updated_at: now
      })
      .eq('id', id)
      .match(scoped ? {assigned_driver_id:actor.userId,order_type:'delivery'} : {})
      .eq('status', 'ready_for_pickup')
      .select('id')
      .maybeSingle();

    if (updateError) {
      console.error('Database update failed in acceptDeliveryAction:', updateError);
      return { success: false, error: 'Failed to dispatch order.' };
    }

    if (!updatedRow) {
      return { success: false, error: 'Order was already dispatched or changed concurrently.' };
    }

    after(async () => {
      const push = await import('@/lib/push/dispatch-order-push').catch(() => null);
      await push?.dispatchOrderAcknowledged?.(id, ['delivery-ready']);
    });

    revalidatePath('/[locale]/order/status', 'layout');
    revalidatePath('/admin/orders', 'layout');
    revalidatePath('/admin/delivery', 'layout');
    revalidatePath('/admin/kds', 'layout');
    return { success: true };
  } catch (err: any) {
    console.error('Failed to accept delivery:', err);
    return { success: false, error: err.message || 'Server error occurred.' };
  }
}


export async function completeOrderAction(id: string, paymentReceived: boolean) {
  try {
    const actor = await requirePermission('orders','drive','dispatch');
    const supabase = createAdminClient();

    const order = await getOrder(supabase, id);
    if (order.order_type!=='delivery' && !actor.permissions.includes('orders')) throw Error('Unauthorized');
    const scoped = order.order_type==='delivery' && !actor.permissions.includes('dispatch') && !actor.permissions.includes('orders');
    if (scoped && (order.order_type !== 'delivery' || order.assigned_driver_id !== actor.userId)) throw Error('Unauthorized');

    if (order.status === 'completed') {
      return { success: true };
    }

    const requiredStatus = order.order_type === 'delivery' ? 'out_for_delivery' : 'ready_for_pickup';
    if (order.status !== requiredStatus) {
      return {success: false, error: `Cannot complete order from status: ${order.status}`};
    }

    const now = new Date().toISOString();
    const updatePayload: Record<string, any> = {
      status: 'completed',
      completed_at: now,
      updated_at: now
    };

    if (paymentReceived && order.payment_status !== 'paid') {
      updatePayload.payment_status = 'paid';
    }

    const { data: completedRow, error: updateError } = await supabase
      .from('orders')
      .update(updatePayload)
      .eq('id', id)
      .match(scoped ? {assigned_driver_id:actor.userId,order_type:'delivery'} : {})
      .eq('status', requiredStatus)
      .select('id')
      .maybeSingle();

    if (updateError) {
      console.error('Database update failed in completeOrderAction:', updateError);
      throw new Error('Failed to complete order');
    }

    if (!completedRow) {
      return { success: false, error: 'Order status changed concurrently. Please refresh.' };
    }

    if (order.order_type === 'delivery') {
      after(async () => { await sendOrderDeliveredCustomerEmail(id); });
    }

    revalidatePath('/[locale]/order/status', 'layout');
    revalidatePath('/admin/orders', 'layout');
    revalidatePath('/admin/delivery', 'layout');
    revalidatePath('/admin/kds', 'layout');
    return { success: true };
  } catch (err: any) {
    console.error('Failed to complete order:', err);
    return { success: false, error: err.message || 'Server error occurred.' };
  }
}


export async function updateOrderEtaAction(id: string, etaMinutes: number) {
  try {
    await validateAdminAccess('orders');
    const supabase = createAdminClient();

    const order = await getOrder(supabase, id);

    const allowedStatuses = ['approved', 'preparing'];
    if (!allowedStatuses.includes(order.status)) {
      throw new Error(`Cannot update ETA for order in status: ${order.status}`);
    }

    if (etaMinutes <= 0 || etaMinutes > 360) {
      throw new Error('Please select a valid estimated duration (between 1 and 360 minutes)');
    }

    const now = new Date();
    const estimatedTime = new Date(now.getTime() + etaMinutes * 60000);

    const { data: updatedRow, error: updateError } = await supabase
      .from('orders')
      .update({
        estimated_time: estimatedTime.toISOString(),
        updated_at: now.toISOString()
      })
      .eq('id', id)
      .in('status', allowedStatuses)
      .select('id')
      .maybeSingle();

    if (updateError) {
      console.error('Database update failed in updateOrderEtaAction:', updateError);
      throw new Error('Failed to update estimated time');
    }

    if (!updatedRow) {
      return { success: false, error: 'Order status changed concurrently. Please refresh.' };
    }

    revalidatePath('/[locale]/order/status', 'layout');
    revalidatePath('/admin/orders', 'layout');
    revalidatePath('/admin/kds', 'layout');
    return { success: true };
  } catch (err: any) {
    console.error('Failed to update ETA:', err);
    return { success: false, error: err.message || 'Server error occurred.' };
  }
}

export async function startPreparingOrderAction(id: string) {
  try {
    await validateAdminAccess('orders');
    const supabase = createAdminClient();

    const order = await getOrder(supabase, id);

    if (order.status === 'preparing') {
      return { success: true };
    }

    if (order.status !== 'approved') {
      throw new Error(`Cannot start preparing order from status: ${order.status}`);
    }

    const now = new Date().toISOString();
    const { data: updatedRow, error: updateError } = await supabase
      .from('orders')
      .update({
        status: 'preparing',
        preparing_at: now,
        updated_at: now
      })
      .eq('id', id)
      .eq('status', 'approved')
      .select('id')
      .maybeSingle();

    if (updateError) {
      console.error('Database update failed in startPreparingOrderAction:', updateError);
      throw new Error('Failed to update order status to preparing');
    }

    if (!updatedRow) {
      return { success: false, error: 'Order status changed concurrently. Please refresh.' };
    }

    after(async () => {
      const push = await import('@/lib/push/dispatch-order-push').catch(() => null);
      await push?.dispatchOrderAcknowledged?.(id, ['approved-kds']);
    });

    revalidatePath('/[locale]/order/status', 'layout');
    revalidatePath('/admin/orders', 'layout');
    revalidatePath('/admin/kds', 'layout');
    return { success: true };
  } catch (err: any) {
    console.error('Failed to start preparing order:', err);
    return { success: false, error: err.message || 'Server error occurred.' };
  }
}

export async function recalculateOrderDistanceAction(id: string) {
  try {
    await validateAdminAccess('orders');
    const { refreshOrderDeliveryDistance } = await import('@/lib/delivery/distance');
    const success = await refreshOrderDeliveryDistance(id);
    if (!success) {
      throw new Error('Distance calculation failed. Please verify address details manually.');
    }
    revalidatePath(`/admin/orders/${id}`, 'page');
    revalidatePath('/admin/orders', 'layout');
    return { success: true };
  } catch (err: any) {
    console.error('Failed to recalculate distance:', err);
    return { success: false, error: err.message || 'Server error occurred.' };
  }
}
