import {KitchenNotice} from '@/components/public/kitchen-notice';
import { pageMetadata } from '@/lib/seo/metadata';
import { restaurant } from "@/config/restaurant";
import React from 'react';
import { setRequestLocale } from 'next-intl/server';
import PageTransition from '@/components/ui/page-transition';
import SectionContainer from '@/components/ui/section-container';
import { getPublicCatalogPageData } from '@/lib/public/order-catalog';
import OrderingWorkflowClient from '@/components/public/order/ordering-workflow-client';

type Props = {
  params: Promise<{ locale: string }>;
};

export const revalidate = 120;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return pageMetadata((await params).locale, 'order');
}

export default async function PublicOrderPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);

  const {
    categories,
    items: availableItems,
    preview,
    opStatus,
    settings,
    openingHoursData,
    packagingRules,
    menuItemPackagingRules,
  } = await getPublicCatalogPageData(locale, true);


  const address = settings.restaurant_full_address || settings.restaurant_address || restaurant.address;
  const phone = settings.restaurant_phone ?? '739 683 485';

  return (
    <PageTransition>
      <SectionContainer className="dd-shop">
        <KitchenNotice status={opStatus} pl={locale==='pl'}/>
        <OrderingWorkflowClient routingConfigured={Boolean(process.env.GOOGLE_MAPS_API_KEY || process.env.ROUTING_PROVIDER_API_KEY)} preview={preview}
          categories={categories}
          items={availableItems}
          operationalStatus={{
            delivery_enabled: opStatus?.delivery_enabled ?? preview,
            takeaway_enabled: opStatus?.takeaway_enabled ?? preview,
          }}
          locale={locale as 'pl' | 'en'}
          restaurantInfo={{ address, phone }}
          deliveryHours={openingHoursData.delivery}
          deliveryMinimumOrderValue={settings.delivery_minimum_order_value}
          packagingRules={packagingRules || []}
          menuItemPackagingRules={menuItemPackagingRules || []}
        />
      </SectionContainer>
    </PageTransition>
  );
}
