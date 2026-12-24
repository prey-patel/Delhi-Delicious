import { loadKitchenOrders } from '@/lib/admin/live-orders';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import KdsBoard from '@/components/admin/kds/kds-board';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Kitchen Display System — Delhi Delicious Admin',
  robots: { index: false, follow: false },
};

/**
 * KDS Page — Server Component
 * Access: owner, manager, kitchen only. Staff and public are blocked.
 * Loads initial kitchen-relevant orders and passes to KdsBoard client component.
 */
export default async function KdsPage() {
  const supabase = await createClient();

  // 1. Auth check
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    redirect('/admin/login');
  }

  // 2. Role check — owner, manager, kitchen only
  const { data: profile } = await supabase
    .from('profiles')
    .select('role, is_active, full_name')
    .eq('id', user.id)
    .single();

  if (!profile || !profile.is_active) {
    redirect('/admin/login');
  }

  const allowedRoles = ['owner', 'manager', 'kitchen'];
  if (!allowedRoles.includes(profile.role)) {
    redirect('/admin');
  }

  const kdsOrders = await loadKitchenOrders(supabase)

  return (
    <KdsBoard
      initialOrders={kdsOrders}
      userRole={profile.role}
    />
  );
}
