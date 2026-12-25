import { loadKitchenBoardOrders } from '@/lib/admin/live-orders';
import { createClient } from '@/lib/supabase/server';
import { requireAdminPageRoles } from '@/lib/auth/guards';
import { KITCHEN_ROLES } from '@/lib/auth/roles';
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
  const profile = await requireAdminPageRoles(KITCHEN_ROLES);
  const supabase = await createClient();

  const kdsOrders = await loadKitchenBoardOrders(supabase)

  return (
    <KdsBoard
      initialOrders={kdsOrders}
      userRole={profile.role}
    />
  );
}
