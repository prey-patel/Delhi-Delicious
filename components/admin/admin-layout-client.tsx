'use client';

import { currentAccessSignature } from '@/app/admin/actions';
import { ReactNode, useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import AdminSidebar from './admin-sidebar';

import RealtimeTableListener from '@/components/common/realtime-table-listener';
import { useScreenWakeLock } from '@/hooks/use-screen-wake-lock';
import { AdminAlertsProvider } from '@/components/admin/alerts/admin-alerts-context';
import { AutoplayUnlockOverlay } from '@/components/admin/alerts/autoplay-unlock-overlay';
import { useAdminPushRegister } from '@/hooks/use-admin-push-register';
import { AppUpdateBanner } from '@/components/admin/alerts/app-update-banner';
import type { UserRole } from '@/lib/auth/roles';

export default function AdminLayoutClient({
  children,
  userId, role = null, permissions = [],
}: {
  children: ReactNode;
  userId?:string;
  permissions?: import("@/lib/auth/roles").Permission[];
  role?: UserRole | null;
}) {
  useScreenWakeLock();
  const pathname = usePathname();
  const isLoginPage = pathname === '/admin/login' || pathname.startsWith('/admin/email-actions/');
  useAdminPushRegister(!isLoginPage);
  const isKdsPage = pathname === '/admin/kds';
  const isManagerOrOwner = role === 'owner' || role === 'manager';
  const [kdsTheme, setKdsTheme] = useState<'dark' | 'light'>('light');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const signature = [userId,role,...permissions.slice().sort()].join('|');
  useEffect(() => {
    if (isLoginPage || !userId) return;
    let disposed = false, checking = false;
    async function check() {
      if (document.hidden || checking) return;
      checking = true;
      try {
        const latest = await currentAccessSignature();
        if (!disposed && latest !== signature) {
          window.location.replace(latest ? window.location.href : '/admin/login');
        }
      } catch { /* Retry on reconnect. Server operations always check permissions. */ }
      finally { checking = false; }
    }
    const timer = window.setInterval(check, 60000);
    document.addEventListener('visibilitychange', check);
    return () => {
      disposed = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [signature,isLoginPage,userId]);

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
        <AppUpdateBanner />
        <main className="p-4 sm:p-6">
          {children}
        </main>
      </div>
    );
  }

  return (
    <AdminAlertsProvider enabled={permissions.length > 0}>

      <div 
        className="dd-work flex flex-col w-full admin-theme bg-background text-foreground notranslate relative"
        translate="no"
      >
        <RealtimeTableListener
          channelName={`admin-global-realtime-${role || 'guest'}`}
          tables={
            isManagerOrOwner
              ? [
                  'operational_status',
                  // The live boards already subscribe and refresh their own data.
                  ...(['/admin/delivery', '/admin/orders', '/admin/kds'].includes(pathname) ? [] : ['orders']),
                  ...(['/admin/reservations', '/admin/kds'].includes(pathname) ? [] : ['reservations']),
                ]
              : permissions.includes('tables') && pathname === '/admin/tables'
              ? ['operational_status']
              : []
          }
        />
        <AdminSidebar permissions={permissions}
          role={role}
          onOpen={() => setIsSidebarOpen(true)}
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
        />
        
        <div className="dd-body min-w-0 flex-1 flex flex-col overflow-hidden">
          <AppUpdateBanner />
          {isManagerOrOwner && <AutoplayUnlockOverlay />}
          <main data-route={pathname.split('/')[2] || "home"} key={pathname} className="dd-main flex-1 overflow-auto bg-background">
            {children}
          </main>
        </div>
      </div>
    </AdminAlertsProvider>
  );
}
