import './storefront.css';
import './experience.css';
import { restaurant } from "@/config/restaurant";
import { ReactNode } from 'react';
import Header from '@/components/layout/header';
import Footer from '@/components/layout/footer';
import RealtimeTableListener from '@/components/common/realtime-table-listener';
import OfflineSyncManager from '@/components/public/order/offline-sync-manager';
import { getPublicSystemSettings } from '@/lib/supabase/settings';
import { createClient } from '@/lib/supabase/server';
import MaintenanceScreen from '@/components/public/maintenance/maintenance-screen';
import OwnerPreviewBanner from '@/components/public/maintenance/owner-preview-banner';
import { getLocale } from 'next-intl/server';

type Props = {
  children: ReactNode;
};

export default async function PublicLayout({ children }: Props) {
  const [settings, locale] = await Promise.all([
    getPublicSystemSettings(),
    getLocale(),
  ]);

  const isMaintenanceActive = Boolean(settings.maintenance_mode?.enabled);

  let isOwnerOrManager = false;
  if (isMaintenanceActive) {
    try {
      const supabase = await createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('role, is_active')
          .eq('id', user.id)
          .single();

        if (profile?.is_active && (profile.role === 'owner' || profile.role === 'manager')) {
          isOwnerOrManager = true;
        }
      }
    } catch (e) {
      // In case of session error, default to normal visitor
    }
  }

  // If maintenance mode is ON and visitor is NOT owner/manager, render the maintenance splash screen
  if (isMaintenanceActive && !isOwnerOrManager) {
    return (
      <div className="dd flex flex-col min-h-screen">
        <OfflineSyncManager />
        <RealtimeTableListener
          channelName="public-global-realtime"
          tables={['system_settings', 'operational_status']}
        />
        <MaintenanceScreen
          initialLocale={locale}
          settings={settings.maintenance_mode}
          restaurantPhone={settings.restaurant_phone || restaurant.phone}
          restaurantAddress={settings.restaurant_full_address || restaurant.address}
        />
      </div>
    );
  }

  return (
    <div className="dd flex flex-col min-h-screen">
      {isMaintenanceActive && isOwnerOrManager && (
        <OwnerPreviewBanner locale={locale} />
      )}
      <OfflineSyncManager />
      <RealtimeTableListener
        channelName="public-global-realtime"
        tables={[
          'system_settings',
          'operational_status',
          'service_hours',
          'holiday_closures',
          'categories',
          'menu_items',
          'delivery_fee_rules',
          'packaging_fee_rules',
          'site_content',
          'dining_tables'
        ]}
      />
      <Header />
      <main className="flex-1 flex flex-col">
        {children}
      </main>
      <Footer />
    </div>
  );
}
