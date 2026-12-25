'use client';

import dynamic from 'next/dynamic';

const OfflineSyncManager = dynamic(() => import('./offline-sync-manager'), {
  ssr: false,
});

export default function OfflineSyncWrapper() {
  return <OfflineSyncManager />;
}
