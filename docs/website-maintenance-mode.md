# Website Maintenance Mode (Owner Master Switch)

This document describes the design, security controls, and operational workflows for the **Temporary Website Maintenance Mode** in the Namaste Indian Restaurant platform.

---

## 1. Overview & Purpose
The **Website Maintenance Mode** provides the restaurant owner with an emergency "Master Switch" to temporarily take down all public customer-facing pages (e.g., during menu overhauls, holiday closures, kitchen emergencies, or system updates).

When active:
- **Public Customers:** Instead of normal pages, visitors see a luxury, branded *"Przerwa Techniczna / Scheduled Maintenance"* splash screen with the restaurant logo, phone number, address, and reopening notice.
- **Restaurant Walk-In & Phone Orders Protected:** A prominent one-tap *"Call Restaurant"* button allows customers to still call the restaurant directly.
- **Admin Panel Immunity:** The admin login (`/admin/login`) and management portal (`/admin/*`) remain fully online and accessible.
- **Owner Preview:** If the logged-in owner browses the public website while maintenance is active, they can view the live site with an amber warning banner at the top, enabling them to test changes before making the site public again.
- **Realtime Synchronization:** When the owner turns maintenance mode OFF, connected visitors' screens automatically reload and restore the live website without requiring a manual refresh.

---

## 2. Security & RBAC (Role-Based Access Control)
- **Strictly Owner-Only:** Only users with `role = 'owner'` in `public.profiles` can see and toggle the Maintenance Mode switch.
- **Managers & Staff Blocked:** Managers, kitchen staff, and standard staff cannot toggle or view the switch.
- **Server Action Validation:** `updateMaintenanceModeAction` in `app/admin/users/actions.ts` verifies `caller.role === 'owner'` via Supabase server-side session checks. Any unauthorized role is rejected with HTTP 403 / Error.

---

## 3. Database Migration & Setup

To ensure the Supabase database RPC includes `maintenance_mode`, run the following migration in your **Supabase Dashboard -> SQL Editor**:

```sql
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
RETURNS TABLE(key text, value jsonb) AS $$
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
        'restaurant_name',
        'public_display_name',
        'restaurant_email',
        'google_maps_link',
        'short_description',
        'restaurant_city',
        'restaurant_postal_code',
        'restaurant_country',
        'reservation_max_guests',
        'reservation_min_lead_time_hours',
        'reservation_max_days_ahead',
        'reservation_contact_instructions',
        'delivery_minimum_order_value',
        'maintenance_mode'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
```

---

## 4. How to Use in the Admin Panel

1. Log in as an **Owner** at `/admin/login`.
2. Navigate to **Users & Roles** (`/admin/users`).
3. At the top of the dashboard, you will see the **"Główny Wyłącznik Witryny (Przerwa Techniczna)"** card.
4. Click **"Włącz Przerwę Techniczną"** (or **"Wyłącz Przerwę"** to restore).
5. A confirmation dialog will prompt you to confirm the action.
6. Click **"Dostosuj treść komunikatu i przewidywany czas otwarcia"** if you wish to customize:
   - Estimated reopening time (e.g. `Dzisiaj o 17:00` / `Today at 17:00`)
   - Custom emergency phone number
   - Custom headline or message in Polish & English.
