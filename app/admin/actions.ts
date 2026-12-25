'use server';

import { createClient } from '@/lib/supabase/server';
import { fetchDashboardData, DashboardData } from '@/lib/admin/dashboard';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { validateAdminAccess } from '@/lib/auth/guards';

/**
 * Fetches dashboard details. Re-verifies auth on call.
 */
export async function getDashboardDataAction(): Promise<DashboardData> {
  await validateAdminAccess();
  
  const cookieStore = await cookies();
  const locale = cookieStore.get('NEXT_LOCALE')?.value || 'pl';
  
  return await fetchDashboardData(locale);
}

/**
 * Signs out the current admin/staff user and redirects to login.
 */
export async function logoutAdminAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/admin/login');
}
