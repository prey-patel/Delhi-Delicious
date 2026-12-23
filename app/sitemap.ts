import type { MetadataRoute } from 'next';
import { routing } from '@/i18n/routing';
import { ROUTES } from '@/lib/routes/path';
import { alternateUrls, publicUrl } from '@/lib/seo/site-url';
import { getPublicCategories, getPublicMenuItems } from '@/lib/supabase/menu';
import { categoryPath } from '@/lib/seo/menu';

const pages = [
  ROUTES.home, ROUTES.menu, ROUTES.delivery, ROUTES.reservations, ROUTES.story, ROUTES.gallery,
  ROUTES.contact, ROUTES.privacy, ROUTES.cookie, ROUTES.terms
];

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [categories, items] = await Promise.all([getPublicCategories(), getPublicMenuItems()]);
  const available = new Set(items.filter(item => item.is_available).map(item => item.category_id));
  const sections = categories.filter(c => c.slug && available.has(c.id)).map(c => categoryPath(c.slug));
  return [...pages, ...sections].flatMap(path => routing.locales.map(locale => ({
    url: publicUrl(locale, path),
    alternates: { languages: alternateUrls(path) }
  })));
}
