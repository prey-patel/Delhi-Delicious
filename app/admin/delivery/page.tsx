import {deliveryQueue,drivers} from './access';
import { createClient } from '@/lib/supabase/server';
import { requireAdminPageRoles } from '@/lib/auth/guards';
import DeliveryDispatchBoard from '@/components/admin/delivery/delivery-dispatch-board';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Delivery Dispatch — Delhi Delicious Admin',
  robots: { index: false, follow: false },
};

/**
 * Delivery Dispatch Dashboard — Server Component
 * Access: owner, manager, staff only.
 * Loads initial delivery-relevant orders and passes to DeliveryDispatchBoard client component.
 */
export default async function DeliveryPage() {
  const profile = await requireAdminPageRoles('drive','dispatch');
  const supabase = await createClient();

  const [deliveryOrders, team, { data: settings }] = await Promise.all([
    deliveryQueue(),profile.permissions.includes('dispatch')?drivers():null,
    supabase.from('system_settings').select('key, value').in('key', ['coordinates', 'restaurant_address']),
  ])

  const restaurantAddress = settings?.find(s => s.key === 'restaurant_address')?.value || '';
  const coordinatesData = settings?.find(s => s.key === 'coordinates')?.value;
  const restaurantCoordinates = coordinatesData?.status === 'verified' && coordinatesData?.latitude && coordinatesData?.longitude
    ? { latitude: Number(coordinatesData.latitude), longitude: Number(coordinatesData.longitude) }
    : null;

  return (
    <DeliveryDispatchBoard drivers={team} canReadEvents={profile.permissions.includes('orders')}
      initialOrders={deliveryOrders}
      userRole={profile.role}
      userName={profile.fullName || 'Driver'}
      restaurantAddress={typeof restaurantAddress === 'string' ? restaurantAddress : ''}
      restaurantCoordinates={restaurantCoordinates}
    />
  );
}
