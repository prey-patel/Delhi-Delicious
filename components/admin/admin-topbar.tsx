'use client';

import { disablePush } from '@/hooks/use-admin-push-register';
import { clearKdsTicketCache } from '@/lib/kds/offline-cache';
import { disableNativeKdsMode } from '@/lib/native/android-bridge';
import React from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

import Link from 'next/link';
import { LogOut, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

export default function AdminTopbar({canOrder=false}:{canOrder?:boolean}) {
  const pl = useLocale() === 'pl';
  const router = useRouter();
  const t = useTranslations('adminTopbar');

  const handleLogout = async () => {
    try {
      const supabase = createClient();
      await Promise.allSettled([
        disablePush(),
        clearKdsTicketCache(),
        disableNativeKdsMode(),
      ]);
      await supabase.auth.signOut();
      router.push('/admin/login');
      router.refresh();
    } catch (err) {
      console.error('Logout error:', err);
    }
  };

  return (
    <div className="station-tools">
      {canOrder && <Link href="/admin/orders/new" aria-label={pl ? 'Nowe zamówienie' : 'New order'}>
        <Plus size={19} />
        <span>{pl ? 'POS · Nowe zamówienie' : 'POS · New order'}</span>
      </Link>}
      <button
        aria-label={pl ? 'Switch to English' : 'Przełącz na polski'}
        onClick={() => {
          document.cookie =
            'NEXT_LOCALE=' + (pl ? 'en' : 'pl') + '; path=/; max-age=31536000; SameSite=Lax';
          router.refresh();
        }}
      >
        {pl ? 'EN' : 'PL'}
      </button>
      <button onClick={handleLogout} title={t('logoutButton')} aria-label={t('logoutButton')}>
        <LogOut size={18} />
      </button>
    </div>
  );
}
