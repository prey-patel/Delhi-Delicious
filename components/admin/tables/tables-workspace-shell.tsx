'use client';

import { useState, type ComponentProps } from 'react';
import { BellRing, QrCode } from 'lucide-react';
import { useLocale } from 'next-intl';
import ServiceBoard from './service-board';
import TablesManagement from './tables-management';

type ManagementProps = ComponentProps<typeof TablesManagement>;

export default function TablesWorkspaceShell(props: ManagementProps) {
  const pl = useLocale() === 'pl';
  const [view, setView] = useState<'floor' | 'setup'>('floor');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={pl ? 'Widok stolików' : 'Tables view'}>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'floor'}
          onClick={() => setView('floor')}
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors ${
            view === 'floor'
              ? 'bg-primary text-primary-foreground border-primary shadow-sm'
              : 'bg-card text-muted-foreground border-border hover:text-foreground'
          }`}
        >
          <BellRing size={15} />
          {pl ? 'Obsługa sali i kelner' : 'Waiter & Floor Service'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'setup'}
          onClick={() => setView('setup')}
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors ${
            view === 'setup'
              ? 'bg-primary text-primary-foreground border-primary shadow-sm'
              : 'bg-card text-muted-foreground border-border hover:text-foreground'
          }`}
        >
          <QrCode size={15} />
          {pl ? 'Konfiguracja stolików i QR' : 'Tables & QR Setup'}
        </button>
      </div>

      {view === 'floor' ? <ServiceBoard /> : <TablesManagement {...props} />}
    </div>
  );
}
