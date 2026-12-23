import type { MetadataRoute } from 'next';
import { routing } from '@/i18n/routing';
import { getSiteUrl } from '@/lib/seo/site-url';

/**
 * Generates /robots.txt allowing public pages while excluding admin, API, and token-based tracking routes.
 */
export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();
  const privateLocalePaths = routing.locales.flatMap((locale) => [
    `/${locale}/order/status`,
    `/${locale}/reservations/status`,
    `/${locale}/table/`,
  ]);

  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/admin', '/api/', ...privateLocalePaths],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
