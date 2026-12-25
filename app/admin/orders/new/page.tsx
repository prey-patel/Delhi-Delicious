import React from "react";
import { createClient } from "@/lib/supabase/server";
import { requireAdminPageRoles } from "@/lib/auth/guards";
import { MANAGEMENT_ROLES } from "@/lib/auth/roles";
import ManualOrderForm from "./manual-order-form";

export const dynamic = "force-dynamic";

export default async function NewManualOrderPage() {
  await requireAdminPageRoles(MANAGEMENT_ROLES);
  const supabase = await createClient();

  // 3. Fetch menu items & categories in parallel
  const [menuItemsRes, categoriesRes] = await Promise.all([
    supabase
      .from("menu_items")
      .select("id, name_pl, name_en, price, is_available, is_active, is_deleted, category_id")
      .eq("is_active", true)
      .eq("is_deleted", false),
    supabase
      .from("categories")
      .select("id, name_pl, name_en")
  ]);

  const menuItems = menuItemsRes.data || [];
  const categories = categoriesRes.data || [];

  return (
    <div className="min-h-screen bg-[#FAF9F5] p-4 sm:p-6 lg:p-8 font-sans">
      <ManualOrderForm 
        menuItems={menuItems} 
        categories={categories} 
      />
    </div>
  );
}
