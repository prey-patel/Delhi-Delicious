import {notFound} from 'next/navigation';
import {getMessages, setRequestLocale} from 'next-intl/server';
import {ReactNode} from 'react';
import {routing} from '@/i18n/routing';
import {NextIntlClientProvider} from 'next-intl';
import {PUBLIC_CLIENT_NAMESPACES, pickClientMessages} from '@/lib/i18n/client-messages';

type Props = {
  children: ReactNode;
  params: Promise<{locale: string}>;
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({locale}));
}

export default async function LocaleLayout({children, params}: Props) {
  const {locale} = await params;

  // Validate that the incoming locale parameter is either 'pl' or 'en'
  if (!routing.locales.includes(locale as any)) {
    notFound();
  }

  // Set request locale for server caching
  setRequestLocale(locale);

  // Load only the client-side namespaces needed by public storefront routes
  const messages = pickClientMessages(await getMessages({ locale }), PUBLIC_CLIENT_NAMESPACES);

  return (
    <NextIntlClientProvider messages={messages}>
      {locale !== 'pl' && (
        <script
          dangerouslySetInnerHTML={{
            __html: `document.documentElement.lang=${JSON.stringify(locale)};`,
          }}
        />
      )}
      <div lang={locale} className="flex-1 flex flex-col">
        {children}
      </div>
    </NextIntlClientProvider>
  );
}
