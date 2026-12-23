import { cache } from 'react';
import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { getStoreMenu } from '@/lib/store-menu';
import { categoryPath, dishAnchor, menuSection } from '@/lib/seo/menu';
import { localizedMetadata } from '@/lib/seo/metadata';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ locale: string; category: string }> };

const getCategory = cache(async (slug: string) => {
  const { categories, items, preview } = await getStoreMenu();
  const category = categories.find(c => c.slug === slug);
  if (!category) notFound();
  const dishes = items.filter(item => item.category_id === category.id);
  if (!dishes.length) notFound();
  return { category, dishes, preview };
});

export async function generateMetadata({ params }: Props) {
  const { locale, category: slug } = await params;
  const { category, dishes, preview } = await getCategory(slug);
  const pl = locale === 'pl';
  const name = pl ? category.name_pl : category.name_en;
  const examples = dishes.slice(0, 3).map(d => pl ? d.name_pl : d.name_en).join(', ');
  const title = name + (pl ? ' – menu i ceny' : ' – menu and prices') + ' | Delhi Delicious Ząbki';
  const description = pl
    ? name + ' w Delhi Delicious w Ząbkach. ' + examples + '. Sprawdź ceny i zamów z dostawą lub na wynos.'
    : name + ' at Delhi Delicious in Ząbki. ' + examples + '. Check prices and order for delivery or pickup.';
  return {
    ...localizedMetadata(locale, categoryPath(slug), title, description),
    ...(preview && { robots: { index: false } })
  };
}

export default async function CategoryPage({ params }: Props) {
  const { locale, category: slug } = await params;
  setRequestLocale(locale);
  const { category, dishes, preview } = await getCategory(slug);
  const pl = locale === 'pl';
  const money = new Intl.NumberFormat(pl ? 'pl-PL' : 'en-PL', { style: 'currency', currency: 'PLN' });
  const data = { '@context': 'https://schema.org', ...menuSection(locale, category, dishes) };
  return (
    <article className="dd-wrap max-w-6xl py-10 md:py-16">
      {!preview && <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }}/>}
      <Link href="/menu" className="inline-flex items-center gap-2 text-primary hover:underline">
        <ArrowLeft size={16}/>{pl ? 'Całe menu' : 'Full menu'}
      </Link>
      <header className="my-8">
        <div className="dd-eyebrow">Delhi Delicious · Ząbki</div>
        <h1 className="my-4 font-serif text-4xl md:text-6xl">{data.name}</h1>
        {preview && <p>{pl ? 'Podgląd menu' : 'Menu preview'}</p>}
        <p>{pl ? 'Wybierz danie, aby zamówić je z dostawą lub odbiorem w restauracji.' :
          'Choose a dish to order for delivery or pickup at the restaurant.'}</p>
      </header>
      <div className="grid gap-x-12 md:grid-cols-2">
        {dishes.map((dish, index) => {
          const item = data.hasMenuItem[index];
          return (
            <section id={dishAnchor(dish.id)} key={dish.id} className="scroll-mt-24 border-t py-5 target:bg-orange-50">
              <Link prefetch={false} href={{ pathname: '/order', query: { dish: dish.id } }}
                className="flex items-start justify-between gap-4 hover:text-primary">
                <h2 className="font-serif text-xl">{item.name}</h2>
                <span className="flex shrink-0 items-center gap-2 font-semibold">{money.format(dish.price)}<ArrowUpRight size={16}/></span>
              </Link>
              {item.description && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.description}</p>}
            </section>
          );
        })}
      </div>
      <Link className="dd-btn mt-6" href="/delivery">{pl ? 'Zasięg i koszty dostawy' : 'Delivery areas and fees'}</Link>
    </article>
  );
}
