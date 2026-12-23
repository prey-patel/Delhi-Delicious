import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ROUTES } from '@/lib/routes/path';
import { alternateUrls, getSiteUrl, publicUrl } from './site-url';

type Page = Exclude<keyof typeof ROUTES, 'admin' | 'status'>;

export async function pageMetadata(locale: string, page: Page): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: 'seo' });
  const title = t(`${page}Title`);
  const description = t(`${page}Desc`);
  // The menu and ordering routes render the same catalog and checkout.
  const path = page === 'order' ? ROUTES.menu : ROUTES[page];
  const image = getSiteUrl() + '/images/' + (page === 'story' ? 'deepak-chef.jpg' : 'butter_chicken.png');
  return localizedMetadata(locale, path, title, description, image);
}

export function localizedMetadata(locale: string, path: string, title: string, description: string,
  image = getSiteUrl() + '/images/delhi-table.avif'): Metadata {
  const canonical = publicUrl(locale, path);
  return {
    title, description,
    alternates: { canonical, languages: alternateUrls(path) },
    openGraph: {
      type: 'website', siteName: 'Delhi Delicious', title, description, url: canonical,
      locale: locale === 'pl' ? 'pl_PL' : 'en_US', images: [image]
    },
    twitter: { card: 'summary_large_image', title, description, images: [image] }
  };
}
