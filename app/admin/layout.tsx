import './workspace.css';
import './station.css';
import './folio.css';
import { ReactNode } from 'react';
import AdminLayoutClient from '@/components/admin/admin-layout-client';
import { NextIntlClientProvider } from 'next-intl';
import plMessages from '@/messages/pl.json';
import enMessages from '@/messages/en.json';
import { cookies } from 'next/headers';
import { getCurrentAdminProfile } from '@/lib/auth/guards';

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
  const messages = locale === 'en' ? enMessages : plMessages;

  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <AdminLayoutClient role={profile?.role ?? null}>
        {children}
      </AdminLayoutClient>
    </NextIntlClientProvider>
  );
}


