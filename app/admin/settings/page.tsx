import Link from 'next/link';
import React from 'react';

import { createAdminClient } from '@/lib/supabase/admin';
import { requireAdminPageRoles } from '@/lib/auth/guards';
import { getCanonicalAppUrl } from '@/lib/seo/site-url';
import SettingsClient from './settings-client';

export const dynamic = 'force-dynamic';

export default async function AdminSettingsPage() {
  const profile = await requireAdminPageRoles('settings');
  const supabase = createAdminClient();

  // 3. Fetch settings data in parallel (including gallery assets)
  const [
    settingsRes,
    opStatusRes,
    serviceHoursRes,
    deliveryZonesRes,
    deliveryRulesRes,
    packagingFeesRes,
    holidayClosuresRes,
    galleryImagesRes
  ] = await Promise.all([
    supabase.from('system_settings').select('key, value'),
    supabase.from('operational_status').select('id, delivery_enabled, takeaway_enabled, reservations_enabled, dine_in_status, dine_in_ordering_enabled, kitchen_busy_mode, temporary_message_pl, temporary_message_en, estimated_delay_minutes').single(),
    supabase.from('service_hours').select('id, service_type, day_of_week, slot_number, open_time, close_time, is_closed, min_lead_time_minutes, max_preorder_days, last_order_time, display_order').order('day_of_week', { ascending: true }).order('display_order', { ascending: true }),
    supabase.from('delivery_zones').select('id, name, is_active, radius_km, min_order_amount, delivery_fee, estimated_delivery_minutes').order('name', { ascending: true }),
    supabase.from('delivery_fee_rules').select('id, name, min_distance_km, max_distance_km, fee_amount, rule_action, message_pl, message_en, is_active, display_order').order('display_order', { ascending: true }),
    supabase.from('packaging_fee_rules').select('id, name_pl, name_en, fee_type, amount, applies_to_delivery, applies_to_takeaway, applies_to_dine_in, is_active').order('fee_type', { ascending: true }),
    supabase.from('holiday_closures').select('id, date, title_pl, title_en, affected_service, is_closed, custom_open_time, custom_close_time, message_pl, message_en').order('date', { ascending: true }),
    supabase.from('media_assets').select('id, file_path, alt_text_pl, alt_text_en, created_at').eq('bucket', 'gallery-images').order('created_at', { ascending: false })
  ]);

  const rawSettings = settingsRes.data || [];
  const systemSettings = rawSettings.reduce((acc: Record<string, any>, item: { key: string; value: any }) => {
    acc[item.key] = item.value;
    return acc;
  }, {});

  const rawGallery = galleryImagesRes.data || [];
  const galleryImages = [];

  if (rawGallery.length > 0) {
    const adminClient = createAdminClient();
    const { data: links, error } = await adminClient.storage
      .from('gallery-images')
      .createSignedUrls(rawGallery.map(asset => asset.file_path), 3600);
    if (error) console.error('Gallery preview signing failed:', error);
    const urls = new Map(links?.map(link => [link.path, link.signedUrl]));
    for (const asset of rawGallery) {
      const url = urls.get(asset.file_path);
      if (url) {
        galleryImages.push({
          id: asset.id,
          file_path: asset.file_path,
          url,
          alt_text_pl: asset.alt_text_pl,
          alt_text_en: asset.alt_text_en,
          created_at: asset.created_at
        });
      }
    }
  }

  return (
    <>{profile.role==='owner'&&<Link className="inline-block px-5 py-3 my-2 mr-2 bg-orange-900 text-white rounded-lg" href="/admin/promotions">Promotions &amp; specials · Promocje →</Link>}{profile.role==='owner'&&<Link className="inline-block px-5 py-3 my-2 bg-orange-50 text-amber-950 rounded-lg" href="/admin/settings/homepage">Homepage manager · Strona główna →</Link>}<SettingsClient
      profile={{ role: profile.role, is_active: profile.isActive }}
      systemSettings={systemSettings}
      operationalStatus={opStatusRes.data || null}
      serviceHours={serviceHoursRes.data || []}
      deliveryZones={deliveryZonesRes.data || []}
      deliveryRules={deliveryRulesRes.data || []}
      packagingFees={packagingFeesRes.data || []}
      holidayClosures={holidayClosuresRes.data || []}
      galleryImages={galleryImages}
      defaultSiteUrl={getCanonicalAppUrl()}
    /></>
  );
}
