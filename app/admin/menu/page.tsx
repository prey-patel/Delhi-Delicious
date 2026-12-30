import React from 'react';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireAdminPageRoles } from '@/lib/auth/guards';
import MenuCmsClient from '@/components/admin/menu/menu-cms-client';

export const dynamic = 'force-dynamic';

export default async function AdminMenuCmsPage() {
  await requireAdminPageRoles('menu');
  const supabase = createAdminClient();

  // Load non-deleted categories sorted by display order
  const { data: categories, error: catError } = await supabase
    .from('categories')
    .select('id, name_pl, name_en, slug, display_order, is_active')
    .eq('is_deleted', false)
    .order('display_order', { ascending: true });

  if (catError) {
    console.error('Error fetching categories in Admin CMS:', catError);
  }

  // Load non-deleted menu items sorted by display order
  const { data: items, error: itemError } = await supabase
    .from('menu_items')
    .select('id, category_id, name_pl, name_en, price, display_order, is_available, is_active, is_chef_special, description_pl, description_en')
    .eq('is_deleted', false)
    .order('display_order', { ascending: true });

  if (itemError) {
    console.error('Error fetching menu items in Admin CMS:', itemError);
  }

  // Format price output to plain javascript number just in case pg returns it as string (numeric type)
  const formattedItems = (items || []).map((item) => ({
    ...item,
    price: typeof item.price === 'string' ? parseFloat(item.price) : item.price,
  }));

  return (
    <MenuCmsClient
      categories={categories || []}
      items={formattedItems}
    />
  );
}
