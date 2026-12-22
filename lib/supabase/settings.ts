import { restaurant } from "@/config/restaurant";
import "server-only";
import { cache } from 'react';
import { unstable_cache } from 'next/cache';

import { createAdminClient } from './admin';

export type PublicSettings = {
  restaurant_address?: string;
  restaurant_full_address?: string;
  restaurant_phone?: string;
  opening_status?: { is_open: boolean; message: string | null };
  public_messages?: { alert_banner: string | null; welcome_message: string };
  public_service_hours?: { dine_in: string; delivery: string };
  coordinates?: { status: string; latitude: number | null; longitude: number | null };
  // Profile settings
  restaurant_name?: string;
  public_display_name?: string;
  restaurant_email?: string;
  google_maps_link?: string;
  short_description?: string;
  restaurant_city?: string;
  restaurant_postal_code?: string;
  restaurant_country?: string;
  // Reservation rules
  reservation_max_guests?: number;
  reservation_min_lead_time_hours?: number;
  reservation_max_days_ahead?: number;
  reservation_contact_instructions?: string;
  // Delivery settings
  delivery_minimum_order_value?: number;
  // Maintenance mode
  maintenance_mode?: MaintenanceModeSetting;
};

export type MaintenanceModeSetting = {
  enabled: boolean;
  headline_pl?: string;
  headline_en?: string;
  message_pl?: string;
  message_en?: string;
  phone?: string;
  estimated_return?: string;
  updated_at?: string;
  updated_by?: string;
};

/**
 * Server-only helper to fetch public-safe settings via get_public_system_settings RPC.
 * Returns defaults if settings are missing or database is offline.
 */
async function fetchPublicSystemSettings(): Promise<PublicSettings> {
  const defaults: PublicSettings = {
    restaurant_address: restaurant.street,
    restaurant_full_address: restaurant.address,
    restaurant_phone: restaurant.phone,
    opening_status: { is_open: true, message: null },
    public_messages: { alert_banner: null, welcome_message: 'Welcome to Delhi Delicious!' },
    public_service_hours: { dine_in: '12:00 - 22:00', delivery: '12:00 - 21:30' },
    coordinates: { status: 'unverified', latitude: null, longitude: null },
    restaurant_name: restaurant.name,
    public_display_name: restaurant.name,
    restaurant_email: 'preyapatel247@gmail.com',
    google_maps_link: '',
    short_description: 'Authentic Indian restaurant in Ząbki',
    restaurant_city: restaurant.city,
    restaurant_postal_code: restaurant.postalCode,
    restaurant_country: 'Poland',
    reservation_max_guests: 8,
    reservation_min_lead_time_hours: 2,
    reservation_max_days_ahead: 30,
    reservation_contact_instructions: 'For large parties, please call the restaurant directly.',
    delivery_minimum_order_value: 0,
    maintenance_mode: {
      enabled: false,
      headline_pl: 'Przerwa Techniczna',
      headline_en: 'Scheduled Maintenance',
      message_pl: 'Nasza strona internetowa przechodzi obecnie zaplanowaną przerwę techniczną. Wkrótce wrócimy! W sprawach pilnych prosimy o kontakt telefoniczny.',
      message_en: 'Our website is temporarily undergoing scheduled maintenance. We will be back online shortly! For immediate phone orders or inquiries, please call us.',
      phone: restaurant.phone,
      estimated_return: ''
    }
  };

  try {
    const supabase = createAdminClient();
    const { data, error } = await supabase.rpc('get_public_system_settings');

    if (error || !data || !Array.isArray(data)) {
      return defaults;
    }

    const settings: Record<string, any> = {};
    data.forEach((item: { key: string; value: any }) => {
      settings[item.key] = item.value;
    });

    const rawAddress = settings.restaurant_address || defaults.restaurant_address || '';
    const city = settings.restaurant_city || defaults.restaurant_city || '';
    const zip = settings.restaurant_postal_code || defaults.restaurant_postal_code || '';
    const country = settings.restaurant_country || defaults.restaurant_country || '';

    let fullAddress = rawAddress;
    if (zip && !rawAddress.includes(zip)) {
      const cityZip = [zip, city].filter(Boolean).join(' ');
      if (cityZip) {
        fullAddress = `${rawAddress}, ${cityZip}`;
      }
    } else if (city && !rawAddress.includes(city)) {
      fullAddress = `${rawAddress}, ${city}`;
    }
    if (country && !fullAddress.includes(country)) {
      fullAddress = `${fullAddress}, ${country}`;
    }

    return {
      restaurant_address: settings.restaurant_address || defaults.restaurant_address,
      restaurant_full_address: fullAddress,
      restaurant_phone: settings.restaurant_phone || defaults.restaurant_phone,
      opening_status: settings.opening_status || defaults.opening_status,
      public_messages: settings.public_messages || defaults.public_messages,
      public_service_hours: settings.public_service_hours || defaults.public_service_hours,
      coordinates: settings.coordinates || defaults.coordinates,
      restaurant_name: settings.restaurant_name || defaults.restaurant_name,
      public_display_name: settings.public_display_name || defaults.public_display_name,
      restaurant_email: settings.restaurant_email || defaults.restaurant_email,
      google_maps_link: settings.google_maps_link || defaults.google_maps_link,
      short_description: settings.short_description || defaults.short_description,
      restaurant_city: settings.restaurant_city || defaults.restaurant_city,
      restaurant_postal_code: settings.restaurant_postal_code || defaults.restaurant_postal_code,
      restaurant_country: settings.restaurant_country || defaults.restaurant_country,
      reservation_max_guests: typeof settings.reservation_max_guests === 'number' ? settings.reservation_max_guests : defaults.reservation_max_guests,
      reservation_min_lead_time_hours: typeof settings.reservation_min_lead_time_hours === 'number' ? settings.reservation_min_lead_time_hours : defaults.reservation_min_lead_time_hours,
      reservation_max_days_ahead: typeof settings.reservation_max_days_ahead === 'number' ? settings.reservation_max_days_ahead : defaults.reservation_max_days_ahead,
      reservation_contact_instructions: settings.reservation_contact_instructions || defaults.reservation_contact_instructions,
      delivery_minimum_order_value: typeof settings.delivery_minimum_order_value === 'number' ? settings.delivery_minimum_order_value : (settings.delivery_minimum_order_value !== undefined ? Number(settings.delivery_minimum_order_value) : defaults.delivery_minimum_order_value),
      maintenance_mode: settings.maintenance_mode ? {
        enabled: Boolean(settings.maintenance_mode.enabled),
        headline_pl: settings.maintenance_mode.headline_pl || defaults.maintenance_mode?.headline_pl,
        headline_en: settings.maintenance_mode.headline_en || defaults.maintenance_mode?.headline_en,
        message_pl: settings.maintenance_mode.message_pl || defaults.maintenance_mode?.message_pl,
        message_en: settings.maintenance_mode.message_en || defaults.maintenance_mode?.message_en,
        phone: settings.maintenance_mode.phone || defaults.maintenance_mode?.phone,
        estimated_return: settings.maintenance_mode.estimated_return || '',
        updated_at: settings.maintenance_mode.updated_at,
        updated_by: settings.maintenance_mode.updated_by
      } : defaults.maintenance_mode
    };
  } catch (err) {
    console.error('Failed to load public system settings:', err);
    return defaults;
  }
}

const getCachedPublicSystemSettings = unstable_cache(
  async () => fetchPublicSystemSettings(),
  ['public-system-settings'],
  {
    revalidate: 300, // 5 minutes
    tags: ['public-system-settings']
  }
);

export const getPublicSystemSettings = cache(async () => {
  return getCachedPublicSystemSettings();
});
