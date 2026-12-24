import { loadDeliveryOrders } from '@/lib/admin/live-orders';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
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
  const supabase = await createClient();

  // 1. Auth check
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    redirect('/admin/login');
  }

  // 2. Role check — owner, manager, staff only
  const { data: profile } = await supabase
    .from('profiles')
    .select('role, is_active, full_name')
    .eq('id', user.id)
    .single();

  if (!profile || !profile.is_active) {
    redirect('/admin/login');
  }

  const allowedRoles = ['owner', 'manager', 'staff'];
  if (!allowedRoles.includes(profile.role)) {
    redirect('/admin');
  }

  const [deliveryOrders, { data: settings }] = await Promise.all([
    loadDeliveryOrders(supabase),
    supabase.from('system_settings').select('key, value').in('key', ['coordinates', 'restaurant_address']),
  ])

  const restaurantAddress = settings?.find(s => s.key === 'restaurant_address')?.value || '';
  const coordinatesData = settings?.find(s => s.key === 'coordinates')?.value;
  const restaurantCoordinates = coordinatesData?.status === 'verified' && coordinatesData?.latitude && coordinatesData?.longitude
    ? { latitude: Number(coordinatesData.latitude), longitude: Number(coordinatesData.longitude) }
    : null;

  return (
    <DeliveryDispatchBoard
      initialOrders={deliveryOrders}
      userRole={profile.role}
      userName={profile.full_name || 'Driver'}
      restaurantAddress={typeof restaurantAddress === 'string' ? restaurantAddress : ''}
      restaurantCoordinates={restaurantCoordinates}
    />
  );
}
