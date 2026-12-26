import { restaurant } from '@/config/restaurant';
import React from 'react';
import { setRequestLocale } from 'next-intl/server';
import PageTransition from '@/components/ui/page-transition';
import SectionContainer from '@/components/ui/section-container';
import OrderingWorkflowClient from '@/components/public/order/ordering-workflow-client';
import { publicUrl } from '@/lib/seo/site-url';
import { pageMetadata } from '@/lib/seo/metadata';
import { categoryPath, menuSection } from '@/lib/seo/menu';
import { Link } from '@/i18n/routing';
import { getPublicCatalogPageData } from '@/lib/public/order-catalog';

export const revalidate = 120;
type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  return pageMetadata((await params).locale, 'menu');
}

export default async function MenuPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { items, categories, preview, settings, openingHoursData, opStatus, packagingRules, menuItemPackagingRules } =
    await getPublicCatalogPageData(locale, true);

  const sections = categories
    .map(category => ({
      category,
      dishes: items.filter(item => item.category_id === category.id)
    }))
    .filter(group => group.dishes.length > 0);

  const url = publicUrl(locale, '/menu');
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Menu',
    name: 'Delhi Delicious',
    '@id': url + '#menu',
    url,
    inLanguage: locale,
    hasMenuSection: sections.map(({ category, dishes }) =>
      menuSection(locale, category, dishes, { includeDescription: false })
    )
  };

  const address = settings.restaurant_full_address || settings.restaurant_address || restaurant.address;
  const phone = settings.restaurant_phone ?? '739 683 485';

  return (
    <>
      {!preview && sections.length > 0 && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }}
        />
      )}
      <PageTransition>
        <SectionContainer className="dd-shop">
          <OrderingWorkflowClient
            routingConfigured={Boolean(process.env.GOOGLE_MAPS_API_KEY || process.env.ROUTING_PROVIDER_API_KEY)}
            preview={preview}
            categories={categories}
            items={items}
            operationalStatus={{
              delivery_enabled: opStatus?.delivery_enabled ?? preview,
              takeaway_enabled: opStatus?.takeaway_enabled ?? preview,
            }}
            locale={locale as 'pl' | 'en'}
            restaurantInfo={{ address, phone }}
            deliveryHours={openingHoursData.delivery}
            deliveryMinimumOrderValue={settings.delivery_minimum_order_value}
            packagingRules={packagingRules}
            menuItemPackagingRules={menuItemPackagingRules}
          />
        </SectionContainer>
      </PageTransition>
      {sections.length > 0 && (
        <nav className="dd-wrap pb-12" aria-label={locale === 'pl' ? 'Kategorie menu' : 'Menu categories'}>
          <h2 className="mb-4 font-serif text-2xl">
            {locale === 'pl' ? 'Menu według kategorii' : 'Browse the menu by category'}
          </h2>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            {sections.map(({ category }) => (
              <Link
                key={category.id}
                prefetch={false}
                className="text-primary underline-offset-4 hover:underline"
                href={categoryPath(category.slug)}
              >
                {locale === 'pl' ? category.name_pl : category.name_en}
              </Link>
            ))}
          </div>
        </nav>
      )}
    </>
  );
}
