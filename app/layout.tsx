import { headers } from 'next/headers';
import { ReactNode } from 'react';
import type { Metadata } from 'next';
import { getSiteUrl } from '@/lib/seo/site-url';
import './typography.css';
import PwaRegister from '@/components/pwa-register';
import DomSafetyPatch from '@/components/common/dom-safety-patch';
import './globals.css';

export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(getSiteUrl()),
    icons: {
      icon: '/icon-192.png',
      shortcut: '/icon-192.png',
      apple: '/icon-192.png',
    },
    appleWebApp: {
      capable: true,
      statusBarStyle: 'default',
      title: 'Delhi Delicious',
    },
    formatDetection: {
      telephone: false,
    },
  };
}

export const viewport = {
  themeColor: '#ff962f',
};

type Props = {
  children: ReactNode;
};

export default async function RootLayout({ children }: Props) {
  const locale = (await headers()).get('x-next-intl-locale') === 'en' ? 'en' : 'pl';
  return (
    <html lang={locale} suppressHydrationWarning>
      <body className="antialiased min-h-screen bg-background text-foreground flex flex-col font-sans" suppressHydrationWarning>
        <DomSafetyPatch />
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[9999] focus:px-4 focus:py-2 focus:bg-primary focus:text-primary-foreground focus:rounded-md focus:shadow-lg focus:outline-none font-bold text-xs uppercase tracking-wider"
        >
          Skip to main content / Przejdź do treści
        </a>
        <PwaRegister />
        <div id="main-content" className="flex-1 flex flex-col">
          {children}
        </div>
      </body>
    </html>
  );
}

