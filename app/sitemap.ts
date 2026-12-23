import type { MetadataRoute } from 'next';
import { routing } from '@/i18n/routing';
import { ROUTES } from '@/lib/routes/path';
import { getSiteUrl } from '@/lib/seo/site-url';

type PublicRouteConfig = {
  path: string;
  changeFrequency: NonNullable<MetadataRoute.Sitemap[number]['changeFrequency']>;
  priority: number;
};

const PUBLIC_ROUTES: PublicRouteConfig[] = [
  { path: ROUTES.home, changeFrequency: 'daily', priority: 1.0 },
  { path: ROUTES.menu, changeFrequency: 'weekly', priority: 0.9 },
  { path: ROUTES.order, changeFrequency: 'weekly', priority: 0.9 },
  { path: ROUTES.reservations, changeFrequency: 'weekly', priority: 0.8 },
  { path: ROUTES.story, changeFrequency: 'monthly', priority: 0.7 },
  { path: ROUTES.gallery, changeFrequency: 'weekly', priority: 0.7 },
  { path: ROUTES.contact, changeFrequency: 'monthly', priority: 0.8 },
  { path: ROUTES.privacy, changeFrequency: 'yearly', priority: 0.3 },
  { path: ROUTES.cookie, changeFrequency: 'yearly', priority: 0.3 },
  { path: ROUTES.terms, changeFrequency: 'yearly', priority: 0.3 },
];

/**
 * Generates /sitemap.xml for all public localized routes with hreflang alternates.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = getSiteUrl();
  const lastModified = new Date();

  const buildLocaleUrl = (locale: string, path: string): string => {
    const suffix = path === '/' ? '' : path;
    return `${siteUrl}/${locale}${suffix}`;
  };

  return PUBLIC_ROUTES.flatMap((route) => {
    const languages: Record<string, string> = {
      'x-default': buildLocaleUrl(routing.defaultLocale, route.path),
    };

    for (const locale of routing.locales) {
      languages[locale] = buildLocaleUrl(locale, route.path);
    }

    return routing.locales.map((locale) => ({
      url: buildLocaleUrl(locale, route.path),
      lastModified,
      changeFrequency: route.changeFrequency,
      priority: route.priority,
      alternates: {
        languages,
      },
    }));
  });
}
