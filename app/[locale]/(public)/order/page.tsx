import { pageMetadata } from '@/lib/seo/metadata';
import { restaurant } from "@/config/restaurant";
import React from 'react';
import { setRequestLocale } from 'next-intl/server';
import PageTransition from '@/components/ui/page-transition';
import SectionContainer from '@/components/ui/section-container';
import { getStoreMenu } from '@/lib/store-menu';
import { createAdminClient } from '@/lib/supabase/admin';
import OrderingWorkflowClient from '@/components/public/order/ordering-workflow-client';
import { getPublicSystemSettings } from '@/lib/supabase/settings';
import { getPublicOpeningHours } from '@/lib/public/opening-hours';

type Props = {
  params: Promise<{ locale: string }>;
};

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  return pageMetadata((await params).locale, 'order');
}

export default async function PublicOrderPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);



  const adminClient = createAdminClient();
  const [{ categories, items: availableItems, preview }, opStatusRes, settings, openingHoursData, packagingRulesRes, menuItemPackagingRulesRes] = await Promise.all([
    getStoreMenu(),
    adminClient.from('operational_status').select('delivery_enabled, takeaway_enabled').single(),
    getPublicSystemSettings(),
    getPublicOpeningHours(locale),
    adminClient.from('packaging_fee_rules').select('id, fee_type, name_pl, name_en, amount, applies_to_delivery, applies_to_takeaway, applies_to_dine_in, is_active').eq('is_active', true),
    adminClient.from('menu_item_packaging_rules').select('menu_item_id, packaging_fee_rule_id, default_quantity, is_required').eq('is_required', true)
  ]);
  const opStatus = opStatusRes.data;


  const address = settings.restaurant_full_address || settings.restaurant_address || restaurant.address;
  const phone = settings.restaurant_phone ?? '739 683 485';

  return (
    <PageTransition>
      <SectionContainer className="dd-shop">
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
          packagingRules={packagingRulesRes.data || []}
          menuItemPackagingRules={menuItemPackagingRulesRes.data || []}
        />
      </SectionContainer>
    </PageTransition>
  );
}
