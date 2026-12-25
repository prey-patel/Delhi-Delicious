import React from 'react';
import { createClient } from '@/lib/supabase/server';
import { requireAdminPageRoles } from '@/lib/auth/guards';
import { MANAGEMENT_ROLES } from '@/lib/auth/roles';
import CategoriesCmsClient from '@/components/admin/menu/categories-cms-client';

export const dynamic = 'force-dynamic';

export default async function AdminCategoriesPage() {
  await requireAdminPageRoles(MANAGEMENT_ROLES);
  const supabase = await createClient();

  // Load non-deleted categories sorted by display order
  const { data: categories, error: catError } = await supabase
    .from('categories')
    .select('id, name_pl, name_en, slug, display_order, is_active')
    .eq('is_deleted', false)
    .order('display_order', { ascending: true });

  if (catError) {
    console.error('Error fetching categories:', catError);
  }

  return (
    <CategoriesCmsClient categories={categories || []} />
  );
}
