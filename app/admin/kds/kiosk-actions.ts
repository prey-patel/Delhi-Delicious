'use server';

import { headers } from 'next/headers';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import { validateAdminAccess, validateKdsAccess } from '@/lib/auth/guards';
import { hashRateLimitIdentifier, isRateLimited } from '@/lib/security/rate-limit';
import { hashKioskPin, isValidSixDigitPin, verifyKioskPinHash } from '@/lib/kds/kiosk-pin';

export async function getKioskPinStatusAction(): Promise<{ hasPin: boolean; updatedAt: string | null }> {
  await validateKdsAccess();
  const db = createAdminClient();
  const { data } = await db
    .from('alert_runtime')
    .select('kiosk_pin_hash, kiosk_pin_updated_at')
    .eq('singleton', true)
    .maybeSingle();

  return {
    hasPin: Boolean(data?.kiosk_pin_hash),
    updatedAt: data?.kiosk_pin_updated_at ?? null,
  };
}

export async function setKioskPinAction(rawPin: string): Promise<{ success: boolean; error?: string }> {
  try {
    const userId = await validateAdminAccess();
    const pin = String(rawPin || '').trim();
    if (!isValidSixDigitPin(pin)) {
      return { success: false, error: 'Kitchen Manager PIN must be exactly 6 digits (0-9).' };
    }

    const { hash, salt } = hashKioskPin(pin);
    const nowIso = new Date().toISOString();
    const db = createAdminClient();

    const { error } = await db
      .from('alert_runtime')
      .update({
        kiosk_pin_hash: hash,
        kiosk_pin_salt: salt,
        kiosk_pin_updated_at: nowIso,
      })
      .eq('singleton', true);

    if (error) {
      console.error('[Kiosk PIN] Failed to store PIN:', error);
      return { success: false, error: 'Failed to save Kitchen PIN.' };
    }

    try {
      const {error:auditError}=await db.from('admin_activity_logs').insert({
        admin_id: userId,
        action: 'kiosk_pin_updated',
        details: { updatedAt: nowIso },
      });
      if(auditError) console.error('[Kiosk PIN] Audit write failed',auditError.code);
    } catch {
      console.error('[Kiosk PIN] Audit unavailable');
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Unauthorized' };
  }
}

export async function verifyKioskExitAction(input: {
  mode: 'pin' | 'password';
  pin?: string;
  email?: string;
  password?: string;
}): Promise<{ unlocked: boolean; error?: string; retryAfterSeconds?: number }> {
  try {
    const actorUserId = await validateKdsAccess();
    const hdrs = await headers();
    const ip = hdrs.get('x-forwarded-for')?.split(',')[0] || hdrs.get('x-real-ip') || '127.0.0.1';
    const secret =
      process.env.ORDER_IP_HASH_SECRET ||
      process.env.EMAIL_ACTION_TOKEN_SECRET ||
      process.env.CONTACT_IP_HASH_SECRET;
    if(!secret)return {unlocked:false,error:'Unlock service not configured.'};

    const rlId = hashRateLimitIdentifier('kds_kiosk_unlock', secret, `kiosk:${actorUserId}:${ip}`);
    const rate = await isRateLimited(rlId, 'kds_kiosk_unlock', 5, 300, { failClosed: true });
    if (rate.limited) {
      return {
        unlocked: false,
        retryAfterSeconds: rate.retryAfterSeconds,
        error: `Too many unlock attempts. Try again in ${Math.ceil(rate.retryAfterSeconds / 60)} min.`,
      };
    }

    const db = createAdminClient();

    if (input.mode === 'pin') {
      const pin = String(input.pin || '').trim();
      if (!isValidSixDigitPin(pin)) {
        return { unlocked: false, error: 'Enter a valid 6-digit Kitchen PIN.' };
      }

      const { data: runtime } = await db
        .from('alert_runtime')
        .select('kiosk_pin_hash, kiosk_pin_salt')
        .eq('singleton', true)
        .maybeSingle();

      if (!runtime?.kiosk_pin_hash || !runtime?.kiosk_pin_salt) {
        return {
          unlocked: false,
          error: 'No Kitchen PIN configured yet. Use Manager Password fallback.',
        };
      }

      const valid = verifyKioskPinHash(pin, runtime.kiosk_pin_hash, runtime.kiosk_pin_salt);
      if (!valid) {
        return { unlocked: false, error: 'Incorrect 6-digit Kitchen PIN.' };
      }

      return { unlocked: true };
    }

    const email = String(input.email || '').trim();
    const password = String(input.password || '');
    if (!email || !password) {
      return { unlocked: false, error: 'Enter manager email and password.' };
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !anonKey) {
      return { unlocked: false, error: 'Auth configuration unavailable.' };
    }

    // Stateless verification so the kitchen device's active session cookies are never replaced
    const verifier = createSupabaseClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authErr } = await verifier.auth.signInWithPassword({
      email,
      password,
    });
    if (authErr || !authData.user) {
      return { unlocked: false, error: 'Invalid manager credentials.' };
    }

    const { data: profile } = await db
      .from('profiles')
      .select('role, is_active')
      .eq('id', authData.user.id)
      .maybeSingle();

    if (!profile?.is_active || (profile.role !== 'owner' && profile.role !== 'manager')) {
      return { unlocked: false, error: 'Manager or owner account required to exit Kiosk Mode.' };
    }

    return { unlocked: true };
  } catch (err: any) {
    console.error('[Kiosk Unlock] Verification error:', err);
    return { unlocked: false, error: err?.message || 'Verification failed.' };
  }
}
