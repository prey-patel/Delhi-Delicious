'use client';

import { ReactNode, useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import AdminSidebar from './admin-sidebar';

import RealtimeTableListener from '@/components/common/realtime-table-listener';
import { useScreenWakeLock } from '@/hooks/use-screen-wake-lock';
import { AdminAlertsProvider } from '@/components/admin/alerts/admin-alerts-context';
import { AutoplayUnlockOverlay } from '@/components/admin/alerts/autoplay-unlock-overlay';
import { useAdminPushRegister } from '@/hooks/use-admin-push-register';

export default function AdminLayoutClient({ children }: { children: ReactNode }) {
  useScreenWakeLock();
  const pathname = usePathname();
  const isLoginPage = pathname === '/admin/login';
  useAdminPushRegister(!isLoginPage);
  const isKdsPage = pathname === '/admin/kds';
  const [kdsTheme, setKdsTheme] = useState<'dark' | 'light'>('light');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  useEffect(() => {
    if (!isKdsPage) return;
    const stored = localStorage.getItem('kds_display_v2') as 'dark' | 'light';
    if (stored) {
      setKdsTheme(stored);
    }

    const handleThemeChange = (e: Event) => {
      const customEvent = e as CustomEvent<'dark' | 'light'>;
      setKdsTheme(customEvent.detail);
    };

    window.addEventListener('kds-theme-change', handleThemeChange);
    return () => {
      window.removeEventListener('kds-theme-change', handleThemeChange);
    };
  }, [isKdsPage]);

  if (isLoginPage) {
    return (
      <div 
        className="dd-login min-h-screen admin-theme bg-background text-foreground flex items-center justify-center notranslate"
        translate="no"
      >
        {children}
      </div>
    );
  }

  // KDS page: minimal chrome for kitchen display
  if (isKdsPage) {
    const isLight = kdsTheme === 'light';
    return (
      <div 
        className={`dd-kitchen min-h-screen transition-colors duration-300 notranslate relative ${
          isLight ? 'admin-theme bg-background text-foreground' : 'bg-[#231711] text-white'
        }`}
        translate="no"
      >
        <RealtimeTableListener
          channelName="admin-kds-global-realtime"
          tables={[
            'system_settings',
            'operational_status'
          ]}
        />
        <main className="p-4 sm:p-6">
          {children}
        </main>
      </div>
    );
  }

  return (
    <AdminAlertsProvider>

      <div 
        className="dd-work flex flex-col w-full admin-theme bg-background text-foreground notranslate relative"
        translate="no"
      >
        <RealtimeTableListener
          channelName="admin-global-realtime"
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
            'dining_tables',
            // The live boards already subscribe and refresh their own data.
            ...(['/admin/delivery', '/admin/orders'].includes(pathname) ? [] : ['orders', 'order_items']),
            'reservations'
          ]}
        />
        <AdminSidebar onOpen={() => setIsSidebarOpen(true)} isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />
        
        <div className="dd-body min-w-0 flex-1 flex flex-col overflow-hidden">
          <AutoplayUnlockOverlay />
          <main data-route={pathname.split('/')[2] || "home"} key={pathname} className="dd-main flex-1 overflow-auto bg-background">
            {children}
          </main>
        </div>
      </div>
    </AdminAlertsProvider>
  );
}

