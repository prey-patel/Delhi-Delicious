import './workspace.css';
import './station.css';
import './folio.css';
import './order-surface.css';
import { ReactNode } from 'react';
import AdminLayoutClient from '@/components/admin/admin-layout-client';
import { NextIntlClientProvider } from 'next-intl';
import plMessages from '@/messages/pl.json';
import enMessages from '@/messages/en.json';
import { cookies } from 'next/headers';
import { getCurrentAdminProfile } from '@/lib/auth/guards';
import { ADMIN_CLIENT_NAMESPACES, pickClientMessages } from '@/lib/i18n/client-messages';

type Props = {
  children: ReactNode;
};

export const metadata = {
  robots: { index: false, follow: false },
  title: 'Delhi Delicious Admin Panel',
  description: 'Delhi Delicious Restaurant Admin Panel',
  manifest: '/admin/manifest.webmanifest',
};

export default async function AdminLayout({ children }: Props) {
  const [cookieStore, profile] = await Promise.all([
    cookies(),
    getCurrentAdminProfile(),
  ]);
  const locale = cookieStore.get('NEXT_LOCALE')?.value || 'pl';
  const messages = pickClientMessages(
    locale === 'en' ? enMessages : plMessages,
    ADMIN_CLIENT_NAMESPACES
  );

  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <AdminLayoutClient userId={profile?.userId} permissions={profile?.permissions ?? []} role={profile?.role ?? null}>
        {children}
      </AdminLayoutClient>
    </NextIntlClientProvider>
  );
}
