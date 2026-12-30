import { loadKitchenBoardOrders } from '@/lib/admin/live-orders';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireAdminPageRoles } from '@/lib/auth/guards';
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
  const profile = await requireAdminPageRoles('kitchen');
  const supabase = createAdminClient();

  const kdsOrders = await loadKitchenBoardOrders(supabase)

  return (
    <KdsBoard
      initialOrders={kdsOrders}
      userRole={profile.role} canReadEvents={profile.permissions.includes('orders')}
    />
  );
}
