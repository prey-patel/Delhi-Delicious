import React from 'react';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireAdminPageRoles } from '@/lib/auth/guards';
import { MANAGEMENT_ROLES } from '@/lib/auth/roles';
import ItemForm from '@/components/admin/menu/item-form';
import { cookies } from 'next/headers';

export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ id: string }>;
};

export default async function AdminEditMenuItemPage({ params }: Props) {
  const { id } = await params;

  await requireAdminPageRoles(MANAGEMENT_ROLES);
  const supabase = await createClient();

  // Load the menu item by ID
  const { data: item, error: itemError } = await supabase
    .from('menu_items')
    .select(
      'id, category_id, name_pl, name_en, description_pl, description_en, price, image_url, spiciness, allergens, is_vegetarian, is_vegan, is_gluten_free, is_chef_special, is_popular, is_new, is_available, is_active, display_order'
    )
    .eq('id', id)
    .eq('is_deleted', false)
    .single();

  if (itemError || !item) {
    console.error('Error fetching menu item for edit:', itemError);
    notFound();
  }

  // Load categories for selector dropdown
  const { data: categories, error: catError } = await supabase
    .from('categories')
    .select('id, name_pl, name_en')
    .eq('is_active', true)
    .eq('is_deleted', false)
    .order('display_order', { ascending: true });

  if (catError) {
    console.error('Error fetching categories for selector:', catError);
  }

  // Format price output to plain javascript number just in case pg returns it as string (numeric type)
  const formattedItem = {
    ...item,
    price: typeof item.price === 'string' ? parseFloat(item.price) : item.price,
  };

  const cookieStore = await cookies();
  const locale = cookieStore.get('NEXT_LOCALE')?.value || 'pl';
  const isEn = locale === 'en';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-serif font-bold text-primary">
          {isEn ? 'Edit Menu Item' : 'Edytuj Danie w Menu'}
        </h2>
        <p className="text-xs text-muted-foreground mt-1">
          {isEn
            ? 'Modify dish parameters, image, and verify the changes in the real-time preview.'
            : 'Zmodyfikuj parametry potrawy, zdjęcie i sprawdź podgląd w czasie rzeczywistym.'}
        </p>
      </div>
      <ItemForm categories={categories || []} initialData={formattedItem} />
    </div>
  );
}
