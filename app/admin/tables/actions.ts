'use server';

import { createAdminClient } from '@/lib/supabase/admin';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import crypto from 'crypto';
import { z } from 'zod';
import { validateAdminAccess, validateDeliveryAccess } from '@/lib/auth/guards';

export async function createTableAction(tableNumber: number, capacity: number, section: string, notes?: string | null) {
  try {
    await validateAdminAccess();
    const supabase = await createClient();

    const qrToken = crypto.randomBytes(6).toString('hex'); // 12-char URL safe hex token

    const { error } = await supabase
      .from('dining_tables')
      .insert({
        table_number: tableNumber,
        capacity,
        section,
        notes: notes || null,
        is_active: true,
        qr_token: qrToken
      });

    if (error) {
      console.error('Database error in createTableAction:', error);
      return { success: false, error: error.message };
    }

    revalidatePath('/admin/tables', 'layout');
    return { success: true };
  } catch (err: any) {
    console.error('Failed to create table:', err);
    return { success: false, error: err.message || 'Server error occurred.' };
  }
}

const UpdateTableSchema = z.object({
  table_number: z.number().int().positive().optional(),
  capacity: z.number().int().positive().optional(),
  section: z.string().max(50).optional(),
  notes: z.string().max(500).nullable().optional(),
  is_active: z.boolean().optional()
});

export async function updateTableAction(id: string, rawUpdates: unknown) {
  try {
    await validateAdminAccess();
    const updates = UpdateTableSchema.parse(rawUpdates);
    const supabase = await createClient();

    const { error } = await supabase
      .from('dining_tables')
      .update(updates)
      .eq('id', id);

    if (error) {
      console.error('Database error in updateTableAction:', error);
      return { success: false, error: error.message };
    }

    revalidatePath('/admin/tables', 'layout');
    return { success: true };
  } catch (err: any) {
    console.error('Failed to update table:', err);
    return { success: false, error: err.message || 'Server error occurred.' };
  }
}

export async function deleteTableAction(id: string) {
  try {
    await validateAdminAccess();
    const supabase = await createClient();

    // Check if table has orders
    const { count, error: countError } = await supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('table_id', id);

    if (countError) throw countError;

    if (count && count > 0) {
      // If table has orders, don't hard delete it, just set is_active to false
      const { error } = await supabase
        .from('dining_tables')
        .update({ is_active: false })
        .eq('id', id);

      if (error) throw error;
      revalidatePath('/admin/tables', 'layout');
      return { success: true, message: 'Table contains order history. Deactivated table instead.' };
    }

    const { error } = await supabase
      .from('dining_tables')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('Database error in deleteTableAction:', error);
      return { success: false, error: error.message };
    }

    revalidatePath('/admin/tables', 'layout');
    return { success: true };
  } catch (err: any) {
    console.error('Failed to delete table:', err);
    return { success: false, error: err.message || 'Server error occurred.' };
  }
}

export async function regenerateQrTokenAction(id: string) {
  try {
    await validateAdminAccess();
    const supabase = await createClient();

    const newQrToken = crypto.randomBytes(6).toString('hex');

    const { error } = await supabase
      .from('dining_tables')
      .update({ qr_token: newQrToken })
      .eq('id', id);

    if (error) {
      console.error('Database error in regenerateQrTokenAction:', error);
      return { success: false, error: error.message };
    }

    revalidatePath('/admin/tables', 'layout');
    return { success: true };
  } catch (err: any) {
    console.error('Failed to regenerate QR token:', err);
    return { success: false, error: err.message || 'Server error occurred.' };
  }
}

export async function closeTableSessionAction(sessionId: string, expectedOrderIds?: string[]) {
  try {
    await validateDeliveryAccess();
    const adminClient = createAdminClient();

    const { data: activeOrders, error: checkErr } = await adminClient
      .from('orders')
      .select('id, status, payment_status')
      .eq('table_session_id', sessionId)
      .eq('order_type', 'dine_in')
      .not('status', 'in', '("cancelled","rejected")');

    if (checkErr) throw checkErr;

    const unfinished = (activeOrders || []).filter((o: any) =>
      ['pending', 'approved', 'preparing'].includes(o.status)
    );
    if (unfinished.length > 0) {
      return {
        success: false,
        error: 'Cannot close table while orders are still pending or in preparation.'
      };
    }

    if (Array.isArray(expectedOrderIds)) {
      const currentUnpaidIds = (activeOrders || [])
        .filter((o: any) => o.payment_status !== 'paid')
        .map((o: any) => o.id)
        .sort();
      const expectedSorted = [...expectedOrderIds].sort();
      if (currentUnpaidIds.join(',') !== expectedSorted.join(',')) {
        return {
          success: false,
          error: 'Orders for this table changed since last view. Refresh before settling.'
        };
      }
    }

    const rpcArgs = Array.isArray(expectedOrderIds)
      ? { p_visit: sessionId, p_expected_order_ids: expectedOrderIds }
      : { p_visit: sessionId };

    let { error } = await adminClient.rpc('settle_dining_visit', rpcArgs);
    if (error && (error.code === 'PGRST202' || error.message?.includes('p_expected_order_ids'))) {
      const retry = await adminClient.rpc('settle_dining_visit', { p_visit: sessionId });
      error = retry.error;
    }

    if (error) return { success: false, error: error.message || 'Could not settle table' };
    revalidatePath('/admin/tables', 'layout');
    revalidatePath('/admin/orders', 'layout');
    return { success: true };
  } catch (err: any) {
    console.error('Failed to close table session:', err);
    return { success: false, error: err.message || 'Server error occurred.' };
  }
}
