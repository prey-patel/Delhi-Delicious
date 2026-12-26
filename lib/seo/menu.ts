import type { PublicCategory, PublicMenuItem } from '@/lib/supabase/menu';
import { publicUrl } from './site-url';

export const categoryPath = (slug: string) => '/menu/' + encodeURIComponent(slug);
export const dishAnchor = (id: string) => 'dish-' + id;

export function menuSection(
  locale: string,
  category: PublicCategory,
  items: PublicMenuItem[],
  options: { includeDescription?: boolean } = {}
) {
  const pl = locale === 'pl';
  const url = publicUrl(locale, categoryPath(category.slug));
  const includeDesc = options.includeDescription !== false;
  return {
    '@type': 'MenuSection',
    '@id': url + '#section',
    url,
    name: pl ? category.name_pl : category.name_en,
    inLanguage: locale,
    hasMenuItem: items.map(item => {
      const link = url + '#' + dishAnchor(item.id);
      const desc = includeDesc ? (pl ? item.description_pl : item.description_en) : undefined;
      return {
        '@type': 'MenuItem',
        '@id': link,
        url: link,
        name: pl ? item.name_pl : item.name_en,
        ...(desc ? { description: desc } : {}),
        offers: { '@type': 'Offer', price: item.price, priceCurrency: 'PLN' }
      };
    })
  };
}
