import { publicUrl } from '@/lib/seo/site-url';
import { pageMetadata } from '@/lib/seo/metadata';
import { categoryPath, menuSection } from '@/lib/seo/menu';
import { getStoreMenu } from '@/lib/store-menu';
import { Link } from '@/i18n/routing';
import PublicOrderPage from '../order/page';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  return pageMetadata((await params).locale, 'menu');
}

export default async function MenuPage({ params }: Props) {
  const { locale } = await params;
  const { items, categories, preview } = await getStoreMenu();
  const sections = categories.map(category => ({
    category, dishes: items.filter(item => item.category_id === category.id)
  })).filter(group => group.dishes.length > 0);
  const url = publicUrl(locale, '/menu');
  const data = {
    '@context': 'https://schema.org', '@type': 'Menu', name: 'Delhi Delicious',
    '@id': url + '#menu', url, inLanguage: locale,
    hasMenuSection: sections.map(({ category, dishes }) => menuSection(locale, category, dishes))
  };
  return <>
    {!preview && sections.length > 0 && <script type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }}/>}
    <PublicOrderPage params={params}/>
    {sections.length > 0 && <nav className="dd-wrap pb-12" aria-label={locale === 'pl' ? 'Kategorie menu' : 'Menu categories'}>
      <h2 className="mb-4 font-serif text-2xl">{locale === 'pl' ? 'Menu według kategorii' : 'Browse the menu by category'}</h2>
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        {sections.map(({ category }) => <Link key={category.id} prefetch={false}
          className="text-primary underline-offset-4 hover:underline" href={categoryPath(category.slug)}>
          {locale === 'pl' ? category.name_pl : category.name_en}
        </Link>)}
      </div>
    </nav>}
  </>;
}
