-- Migration: Add maintenance_mode setting and update get_public_system_settings RPC
-- Only owners can modify the maintenance mode setting.

-- 1. Insert default maintenance_mode setting if not present
INSERT INTO public.system_settings (key, value, description)
VALUES (
    'maintenance_mode',
    '{
        "enabled": false,
        "headline_pl": "Przerwa Techniczna",
        "headline_en": "Scheduled Maintenance",
        "message_pl": "Nasza strona internetowa przechodzi obecnie zaplanowaną przerwę techniczną. Wkrótce wrócimy! W sprawach pilnych prosimy o kontakt telefoniczny.",
        "message_en": "Our website is temporarily undergoing scheduled maintenance. We will be back online shortly! For immediate phone orders or inquiries, please call us.",
        "phone": "511984331",
        "estimated_return": ""
    }'::jsonb,
    'Controls temporary maintenance mode for public website, accessible only by owners'
)
ON CONFLICT (key) DO NOTHING;

-- 2. Update get_public_system_settings RPC to whitelist maintenance_mode
CREATE OR REPLACE FUNCTION public.get_public_system_settings()
RETURNS TABLE(key text, value jsonb)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
    RETURN QUERY
    SELECT s.key, s.value
    FROM public.system_settings s
    WHERE s.key IN (
        'restaurant_address',
        'restaurant_phone',
        'timezone',
        'site_url',
        'coordinates',
        'opening_status',
        'public_messages',
        'public_service_hours',
        -- Profile settings
        'restaurant_name',
        'public_display_name',
        'restaurant_email',
        'google_maps_link',
        'short_description',
        'restaurant_city',
        'restaurant_postal_code',
        'restaurant_country',
        -- Reservation rules
        'reservation_max_guests',
        'reservation_min_lead_time_hours',
        'reservation_max_days_ahead',
        'reservation_contact_instructions',
        -- Delivery settings
        'delivery_minimum_order_value',
        -- Maintenance Mode
        'maintenance_mode'
    );
END;
$$;
