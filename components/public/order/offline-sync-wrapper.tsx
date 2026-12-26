'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';

const OfflineSyncManager = dynamic(() => import('./offline-sync-manager'), {
  ssr: false,
});

export default function OfflineSyncWrapper() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const path = typeof window !== 'undefined' ? window.location.pathname : '';
    const isOrderRoute =
      path.includes('/order') || path.includes('/menu') || path.includes('/table');

    if (isOrderRoute || !navigator.onLine) {
      setReady(true);
      return;
    }

    // Defer offline order queue bundle outside ordering routes so storefront LCP stays fast
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => setReady(true), { timeout: 2500 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = setTimeout(() => setReady(true), 2000);
    return () => clearTimeout(timer);
  }, []);

  return ready ? <OfflineSyncManager /> : null;
}
