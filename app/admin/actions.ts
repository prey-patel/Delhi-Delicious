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
  await validateAdminAccess('reports');
  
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
export async function resolveLanding(){
  const {getCurrentAdminProfile}=await import('@/lib/auth/guards');
  const {getRoleLandingPage}=await import('@/lib/auth/roles');
  const current=await getCurrentAdminProfile();
  return getRoleLandingPage(current?.role,current?.permissions);
}
export async function currentAccessSignature() {
  const { getCurrentAdminProfile } = await import('@/lib/auth/guards');
  const user = await getCurrentAdminProfile();
  return user ? [user.userId,user.role,...user.permissions.slice().sort()].join('|') : null;
}
