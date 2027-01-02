import 'server-only';
import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { getStoreMenu } from '@/lib/store-menu';
import { getPublicSystemSettings } from '@/lib/supabase/settings';
import { getPublicOpeningHours } from '@/lib/public/opening-hours';

async function fetchOrderCatalogStatic() {
  const adminClient = createAdminClient();
  const [opStatusRes, packagingRulesRes, menuItemPackagingRulesRes] = await Promise.all([
    adminClient.from('operational_status').select('delivery_enabled, takeaway_enabled, kitchen_busy_mode, estimated_delay_minutes').single(),
    adminClient
      .from('packaging_fee_rules')
      .select('id, fee_type, name_pl, name_en, amount, applies_to_delivery, applies_to_takeaway, applies_to_dine_in, is_active')
      .eq('is_active', true),
    adminClient
      .from('menu_item_packaging_rules')
      .select('menu_item_id, packaging_fee_rule_id, default_quantity, is_required')
      .eq('is_required', true),
  ]);

  return {
    opStatus: opStatusRes.data ?? null,
    packagingRules: packagingRulesRes.data ?? [],
    menuItemPackagingRules: menuItemPackagingRulesRes.data ?? [],
  };
}

const getCachedOrderCatalogStatic = unstable_cache(
  async () => fetchOrderCatalogStatic(),
  ['public-order-catalog-static'],
  {
    revalidate: 120,
    tags: ['public-menu', 'public-system-settings', 'public-opening-hours'],
  }
);

export const getPublicCatalogPageData = cache(async (locale: string, useCache: boolean) => {
  const [menuData, settings, openingHoursData, staticCatalog] = await Promise.all([
    getStoreMenu(),
    getPublicSystemSettings(),
    getPublicOpeningHours(locale),
    useCache ? getCachedOrderCatalogStatic() : fetchOrderCatalogStatic(),
  ]);

  const pl = locale === 'pl';
  const localizedItems = menuData.items.map((item) =>
    pl ? { ...item, description_en: null } : { ...item, description_pl: null }
  );

  return {
    ...menuData,
    items: localizedItems,
    settings,
    openingHoursData,
    ...staticCatalog,
  };
});
