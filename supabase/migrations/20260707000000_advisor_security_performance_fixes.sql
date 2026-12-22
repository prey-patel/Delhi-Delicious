-- Migration: Security & Performance Advisor Hardening
-- Resolves Supabase Security & Performance Advisor warnings:
-- 1. Moves RLS role helpers into a non-exposed `private` schema (fixes lints 0028 & 0029)
--    and revokes unnecessary EXECUTE on `public.rls_auto_enable()` from public roles.
-- 2. Wraps `auth.uid()` and role helpers in `(select ...)` in RLS policies (fixes lint 0003).
-- 3. Consolidates overlapping permissive RLS policies (fixes lint 0006).
-- 4. Drops the duplicate index on `contact_inquiries` (fixes lint 0009).
-- 5. Adds covering indexes for all 27 unindexed foreign keys (fixes lint 0001).

-- ==============================================================================
-- 1. NON-EXPOSED PRIVATE SCHEMA FOR SECURITY DEFINER ROLE HELPERS
-- ==============================================================================
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.is_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (select auth.uid()) AND role = 'owner'::user_role AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION private.is_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (select auth.uid()) AND role = 'manager'::user_role AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION private.is_kitchen()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (select auth.uid()) AND role = 'kitchen'::user_role AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION private.is_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (select auth.uid()) AND role = 'staff'::user_role AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION private.is_admin_or_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (select auth.uid()) AND role IN ('owner'::user_role, 'manager'::user_role) AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION private.has_admin_access()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = (select auth.uid()) AND role IN ('owner'::user_role, 'manager'::user_role) AND is_active = true
  );
$$;

REVOKE ALL ON FUNCTION private.is_owner() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_manager() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_kitchen() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_staff() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_admin_or_manager() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.has_admin_access() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION private.is_owner() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_manager() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_kitchen() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_staff() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_admin_or_manager() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.has_admin_access() TO authenticated, service_role;

-- Revoke public execution on Supabase's event trigger function if present
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace AND proname = 'rls_auto_enable'
  ) THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated';
  END IF;
END
$$;

-- ==============================================================================
-- 2. UPDATE TRIGGER & RPC FUNCTIONS TO USE PRIVATE HELPERS + (SELECT auth.uid())
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.check_order_update_permissions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF private.is_kitchen() THEN
    IF OLD.id IS DISTINCT FROM NEW.id OR
       OLD.customer_id IS DISTINCT FROM NEW.customer_id OR
       OLD.customer_name IS DISTINCT FROM NEW.customer_name OR
       OLD.customer_email IS DISTINCT FROM NEW.customer_email OR
       OLD.customer_phone IS DISTINCT FROM NEW.customer_phone OR
       OLD.order_type IS DISTINCT FROM NEW.order_type OR
       OLD.delivery_address IS DISTINCT FROM NEW.delivery_address OR
       OLD.delivery_postal_code IS DISTINCT FROM NEW.delivery_postal_code OR
       OLD.delivery_city IS DISTINCT FROM NEW.delivery_city OR
       OLD.delivery_latitude IS DISTINCT FROM NEW.delivery_latitude OR
       OLD.delivery_longitude IS DISTINCT FROM NEW.delivery_longitude OR
       OLD.route_distance_km IS DISTINCT FROM NEW.route_distance_km OR
       OLD.route_duration_car_minutes IS DISTINCT FROM NEW.route_duration_car_minutes OR
       OLD.route_duration_walk_minutes IS DISTINCT FROM NEW.route_duration_walk_minutes OR
       OLD.route_provider IS DISTINCT FROM NEW.route_provider OR
       OLD.geocoding_status IS DISTINCT FROM NEW.geocoding_status OR
       OLD.geocoding_error IS DISTINCT FROM NEW.geocoding_error OR
       OLD.address_verified_at IS DISTINCT FROM NEW.address_verified_at OR
       OLD.delivery_fee IS DISTINCT FROM NEW.delivery_fee OR
       OLD.items_subtotal IS DISTINCT FROM NEW.items_subtotal OR
       OLD.packaging_total IS DISTINCT FROM NEW.packaging_total OR
       OLD.other_charges_total IS DISTINCT FROM NEW.other_charges_total OR
       OLD.discount_total IS DISTINCT FROM NEW.discount_total OR
       OLD.total_amount IS DISTINCT FROM NEW.total_amount OR
       OLD.payment_status IS DISTINCT FROM NEW.payment_status OR
       OLD.payment_method IS DISTINCT FROM NEW.payment_method OR
       OLD.token IS DISTINCT FROM NEW.token OR
       OLD.idempotency_key IS DISTINCT FROM NEW.idempotency_key OR
       OLD.customer_language IS DISTINCT FROM NEW.customer_language OR
       OLD.rejection_reason IS DISTINCT FROM NEW.rejection_reason OR
       OLD.cancellation_reason IS DISTINCT FROM NEW.cancellation_reason OR
       OLD.admin_notes IS DISTINCT FROM NEW.admin_notes OR
       OLD.customer_notes IS DISTINCT FROM NEW.customer_notes OR
       OLD.approved_at IS DISTINCT FROM NEW.approved_at OR
       OLD.completed_at IS DISTINCT FROM NEW.completed_at OR
       OLD.estimated_time IS DISTINCT FROM NEW.estimated_time OR
       OLD.created_by_admin_id IS DISTINCT FROM NEW.created_by_admin_id OR
       OLD.created_at IS DISTINCT FROM NEW.created_at
    THEN
      RAISE EXCEPTION 'Kitchen staff is only allowed to update order status and kitchen timestamps.';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NEW.status = 'preparing'::order_status AND OLD.status = 'approved'::order_status THEN
        -- Allowed: Transitioning from approved to preparing
      ELSIF NEW.status = 'ready_for_pickup'::order_status AND OLD.status = 'preparing'::order_status AND OLD.order_type = 'takeaway'::order_type THEN
        -- Allowed: Transitioning takeaway order to ready_for_pickup
      ELSIF NEW.status = 'out_for_delivery'::order_status AND OLD.status = 'preparing'::order_status AND OLD.order_type = 'delivery'::order_type THEN
        -- Allowed: Transitioning delivery order to out_for_delivery
      ELSE
        RAISE EXCEPTION 'Kitchen staff is not allowed to transition order status from % to %.', OLD.status, NEW.status;
      END IF;
    END IF;
  END IF;

  IF private.is_staff() THEN
    IF OLD.total_amount IS DISTINCT FROM NEW.total_amount OR
       OLD.items_subtotal IS DISTINCT FROM NEW.items_subtotal OR
       OLD.delivery_fee IS DISTINCT FROM NEW.delivery_fee OR
       OLD.packaging_total IS DISTINCT FROM NEW.packaging_total OR
       OLD.other_charges_total IS DISTINCT FROM NEW.other_charges_total OR
       OLD.discount_total IS DISTINCT FROM NEW.discount_total OR
       OLD.payment_status IS DISTINCT FROM NEW.payment_status OR
       OLD.payment_method IS DISTINCT FROM NEW.payment_method
    THEN
      RAISE EXCEPTION 'Staff members are not allowed to modify order pricing or payment fields.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.check_profile_update_permissions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF session_user = 'postgres' OR current_setting('role', true) = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF private.is_owner() THEN
    RETURN NEW;
  END IF;

  IF (select auth.uid()) IS DISTINCT FROM NEW.id THEN
    RAISE EXCEPTION 'You are not allowed to update other profiles.';
  END IF;

  IF OLD.role IS DISTINCT FROM NEW.role THEN
    RAISE EXCEPTION 'You are not allowed to change your own role.';
  END IF;

  IF OLD.is_active IS DISTINCT FROM NEW.is_active THEN
    RAISE EXCEPTION 'You are not allowed to change your active status.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_kds_order_status(ord_id uuid, new_status order_status)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (select auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Unauthenticated.';
  END IF;

  IF NOT (private.is_kitchen() OR private.is_admin_or_manager()) THEN
    RAISE EXCEPTION 'Unauthorized.';
  END IF;

  IF private.is_kitchen() AND new_status NOT IN ('preparing'::order_status, 'ready_for_pickup'::order_status, 'completed'::order_status) THEN
    RAISE EXCEPTION 'Kitchen role is only allowed to transition orders to preparing, ready_for_pickup, or completed.';
  END IF;

  UPDATE public.orders
  SET status = new_status
  WHERE id = ord_id;
END;
$$;

-- ==============================================================================
-- 3. RECREATE & CONSOLIDATE RLS POLICIES (FIX LINT 0003 & LINT 0006)
-- ==============================================================================

-- A. profiles
DROP POLICY IF EXISTS select_profiles_owner_manager ON public.profiles;
DROP POLICY IF EXISTS select_profiles_self ON public.profiles;
DROP POLICY IF EXISTS insert_profiles_owner ON public.profiles;
DROP POLICY IF EXISTS update_profiles_policy ON public.profiles;
DROP POLICY IF EXISTS delete_profiles_owner ON public.profiles;

CREATE POLICY select_profiles ON public.profiles
    FOR SELECT TO authenticated
    USING (id = (select auth.uid()) OR (select private.is_admin_or_manager()));

CREATE POLICY insert_profiles_owner ON public.profiles
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_owner()));

CREATE POLICY update_profiles_policy ON public.profiles
    FOR UPDATE TO authenticated
    USING (id = (select auth.uid()) OR (select private.is_owner()))
    WITH CHECK (id = (select auth.uid()) OR (select private.is_owner()));

CREATE POLICY delete_profiles_owner ON public.profiles
    FOR DELETE TO authenticated
    USING ((select private.is_owner()));

-- B. dining_tables
DROP POLICY IF EXISTS select_dining_tables ON public.dining_tables;
DROP POLICY IF EXISTS insert_dining_tables ON public.dining_tables;
DROP POLICY IF EXISTS update_dining_tables ON public.dining_tables;
DROP POLICY IF EXISTS delete_dining_tables ON public.dining_tables;

CREATE POLICY select_dining_tables ON public.dining_tables
    FOR SELECT TO authenticated
    USING ((select private.is_admin_or_manager()) OR (select private.is_staff()) OR (select private.is_kitchen()));

CREATE POLICY insert_dining_tables ON public.dining_tables
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY update_dining_tables ON public.dining_tables
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()))
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY delete_dining_tables ON public.dining_tables
    FOR DELETE TO authenticated
    USING ((select private.is_admin_or_manager()));

-- C. reservations
DROP POLICY IF EXISTS select_reservations ON public.reservations;
DROP POLICY IF EXISTS insert_reservations ON public.reservations;
DROP POLICY IF EXISTS update_reservations ON public.reservations;

CREATE POLICY select_reservations ON public.reservations
    FOR SELECT TO authenticated
    USING ((select private.is_admin_or_manager()) OR (select private.is_staff()));

CREATE POLICY insert_reservations ON public.reservations
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_admin_or_manager()) OR (select private.is_staff()));

CREATE POLICY update_reservations ON public.reservations
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()) OR (select private.is_staff()))
    WITH CHECK ((select private.is_admin_or_manager()) OR (select private.is_staff()));

-- D. reservation_status_events
DROP POLICY IF EXISTS select_reservation_status_events ON public.reservation_status_events;

CREATE POLICY select_reservation_status_events ON public.reservation_status_events
    FOR SELECT TO authenticated
    USING ((select private.is_admin_or_manager()) OR (select private.is_staff()));

-- E. categories
DROP POLICY IF EXISTS select_categories_public ON public.categories;
DROP POLICY IF EXISTS select_categories_admin ON public.categories;
DROP POLICY IF EXISTS insert_categories ON public.categories;
DROP POLICY IF EXISTS update_categories ON public.categories;

CREATE POLICY select_categories_public ON public.categories
    FOR SELECT TO anon
    USING (is_active = true AND is_deleted = false);

CREATE POLICY select_categories_admin ON public.categories
    FOR SELECT TO authenticated
    USING ((is_active = true AND is_deleted = false) OR (select private.is_admin_or_manager()) OR (select private.is_staff()) OR (select private.is_kitchen()));

CREATE POLICY insert_categories ON public.categories
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY update_categories ON public.categories
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()))
    WITH CHECK ((select private.is_admin_or_manager()));

-- F. menu_items
DROP POLICY IF EXISTS select_menu_items_public ON public.menu_items;
DROP POLICY IF EXISTS select_menu_items_admin ON public.menu_items;
DROP POLICY IF EXISTS insert_menu_items ON public.menu_items;
DROP POLICY IF EXISTS update_menu_items ON public.menu_items;

CREATE POLICY select_menu_items_public ON public.menu_items
    FOR SELECT TO anon
    USING (is_active = true AND is_deleted = false);

CREATE POLICY select_menu_items_admin ON public.menu_items
    FOR SELECT TO authenticated
    USING ((is_active = true AND is_deleted = false) OR (select private.is_admin_or_manager()) OR (select private.is_staff()) OR (select private.is_kitchen()));

CREATE POLICY insert_menu_items ON public.menu_items
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY update_menu_items ON public.menu_items
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()))
    WITH CHECK ((select private.is_admin_or_manager()));

-- G. service_hours
DROP POLICY IF EXISTS insert_service_hours ON public.service_hours;
DROP POLICY IF EXISTS update_service_hours ON public.service_hours;
DROP POLICY IF EXISTS delete_service_hours ON public.service_hours;

CREATE POLICY insert_service_hours ON public.service_hours
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY update_service_hours ON public.service_hours
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()))
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY delete_service_hours ON public.service_hours
    FOR DELETE TO authenticated
    USING ((select private.is_admin_or_manager()));

-- H. holiday_closures
DROP POLICY IF EXISTS insert_holiday_closures ON public.holiday_closures;
DROP POLICY IF EXISTS update_holiday_closures ON public.holiday_closures;
DROP POLICY IF EXISTS delete_holiday_closures ON public.holiday_closures;

CREATE POLICY insert_holiday_closures ON public.holiday_closures
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY update_holiday_closures ON public.holiday_closures
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()))
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY delete_holiday_closures ON public.holiday_closures
    FOR DELETE TO authenticated
    USING ((select private.is_admin_or_manager()));

-- I. operational_status
DROP POLICY IF EXISTS insert_operational_status ON public.operational_status;
DROP POLICY IF EXISTS update_operational_status ON public.operational_status;

CREATE POLICY insert_operational_status ON public.operational_status
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY update_operational_status ON public.operational_status
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()))
    WITH CHECK ((select private.is_admin_or_manager()));

-- J. system_settings
DROP POLICY IF EXISTS select_system_settings ON public.system_settings;
DROP POLICY IF EXISTS insert_system_settings ON public.system_settings;
DROP POLICY IF EXISTS update_system_settings ON public.system_settings;

CREATE POLICY insert_system_settings ON public.system_settings
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_owner()));

CREATE POLICY update_system_settings ON public.system_settings
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()))
    WITH CHECK ((select private.is_admin_or_manager()));

-- K. contact_inquiries
DROP POLICY IF EXISTS select_contact_inquiries ON public.contact_inquiries;
DROP POLICY IF EXISTS update_contact_inquiries ON public.contact_inquiries;

CREATE POLICY select_contact_inquiries ON public.contact_inquiries
    FOR SELECT TO authenticated
    USING ((select private.is_admin_or_manager()));

CREATE POLICY update_contact_inquiries ON public.contact_inquiries
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()))
    WITH CHECK ((select private.is_admin_or_manager()));

-- L. site_content
DROP POLICY IF EXISTS insert_site_content ON public.site_content;
DROP POLICY IF EXISTS update_site_content ON public.site_content;

CREATE POLICY insert_site_content ON public.site_content
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY update_site_content ON public.site_content
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()))
    WITH CHECK ((select private.is_admin_or_manager()));

-- M. media_assets
DROP POLICY IF EXISTS select_media_assets_public ON public.media_assets;
DROP POLICY IF EXISTS select_media_assets_admin ON public.media_assets;
DROP POLICY IF EXISTS insert_media_assets ON public.media_assets;
DROP POLICY IF EXISTS update_media_assets ON public.media_assets;
DROP POLICY IF EXISTS delete_media_assets ON public.media_assets;

CREATE POLICY select_media_assets_public ON public.media_assets
    FOR SELECT TO anon
    USING (is_approved = true AND is_public = true);

CREATE POLICY select_media_assets_admin ON public.media_assets
    FOR SELECT TO authenticated
    USING ((is_approved = true AND is_public = true) OR (select private.is_admin_or_manager()));

CREATE POLICY insert_media_assets ON public.media_assets
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY update_media_assets ON public.media_assets
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()))
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY delete_media_assets ON public.media_assets
    FOR DELETE TO authenticated
    USING ((select private.is_admin_or_manager()));

-- N. delivery_zones
DROP POLICY IF EXISTS insert_delivery_zones ON public.delivery_zones;
DROP POLICY IF EXISTS update_delivery_zones ON public.delivery_zones;
DROP POLICY IF EXISTS delete_delivery_zones ON public.delivery_zones;

CREATE POLICY insert_delivery_zones ON public.delivery_zones
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY update_delivery_zones ON public.delivery_zones
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()))
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY delete_delivery_zones ON public.delivery_zones
    FOR DELETE TO authenticated
    USING ((select private.is_admin_or_manager()));

-- O. delivery_postal_codes
DROP POLICY IF EXISTS insert_delivery_postal_codes ON public.delivery_postal_codes;
DROP POLICY IF EXISTS update_delivery_postal_codes ON public.delivery_postal_codes;
DROP POLICY IF EXISTS delete_delivery_postal_codes ON public.delivery_postal_codes;

CREATE POLICY insert_delivery_postal_codes ON public.delivery_postal_codes
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY update_delivery_postal_codes ON public.delivery_postal_codes
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()))
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY delete_delivery_postal_codes ON public.delivery_postal_codes
    FOR DELETE TO authenticated
    USING ((select private.is_admin_or_manager()));

-- P. delivery_fee_rules
DROP POLICY IF EXISTS insert_delivery_fee_rules ON public.delivery_fee_rules;
DROP POLICY IF EXISTS update_delivery_fee_rules ON public.delivery_fee_rules;
DROP POLICY IF EXISTS delete_delivery_fee_rules ON public.delivery_fee_rules;

CREATE POLICY insert_delivery_fee_rules ON public.delivery_fee_rules
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY update_delivery_fee_rules ON public.delivery_fee_rules
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()))
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY delete_delivery_fee_rules ON public.delivery_fee_rules
    FOR DELETE TO authenticated
    USING ((select private.is_admin_or_manager()));

-- Q. packaging_fee_rules
DROP POLICY IF EXISTS insert_packaging_fee_rules ON public.packaging_fee_rules;
DROP POLICY IF EXISTS update_packaging_fee_rules ON public.packaging_fee_rules;
DROP POLICY IF EXISTS delete_packaging_fee_rules ON public.packaging_fee_rules;

CREATE POLICY insert_packaging_fee_rules ON public.packaging_fee_rules
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY update_packaging_fee_rules ON public.packaging_fee_rules
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()))
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY delete_packaging_fee_rules ON public.packaging_fee_rules
    FOR DELETE TO authenticated
    USING ((select private.is_admin_or_manager()));

-- R. menu_item_packaging_rules
DROP POLICY IF EXISTS insert_menu_item_packaging_rules ON public.menu_item_packaging_rules;
DROP POLICY IF EXISTS update_menu_item_packaging_rules ON public.menu_item_packaging_rules;
DROP POLICY IF EXISTS delete_menu_item_packaging_rules ON public.menu_item_packaging_rules;

CREATE POLICY insert_menu_item_packaging_rules ON public.menu_item_packaging_rules
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY update_menu_item_packaging_rules ON public.menu_item_packaging_rules
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()))
    WITH CHECK ((select private.is_admin_or_manager()));

CREATE POLICY delete_menu_item_packaging_rules ON public.menu_item_packaging_rules
    FOR DELETE TO authenticated
    USING ((select private.is_admin_or_manager()));

-- S. orders
DROP POLICY IF EXISTS select_orders ON public.orders;
DROP POLICY IF EXISTS insert_orders ON public.orders;
DROP POLICY IF EXISTS update_orders_admin ON public.orders;
DROP POLICY IF EXISTS update_orders_kitchen ON public.orders;

CREATE POLICY select_orders ON public.orders
    FOR SELECT TO authenticated
    USING ((select private.is_admin_or_manager()) OR (select private.is_staff()) OR (select private.is_kitchen()));

CREATE POLICY insert_orders ON public.orders
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_admin_or_manager()) OR (select private.is_staff()));

CREATE POLICY update_orders ON public.orders
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()) OR (select private.is_staff()) OR (select private.is_kitchen()))
    WITH CHECK ((select private.is_admin_or_manager()) OR (select private.is_staff()) OR (select private.is_kitchen()));

-- T. order_status_events
DROP POLICY IF EXISTS select_order_status_events ON public.order_status_events;

CREATE POLICY select_order_status_events ON public.order_status_events
    FOR SELECT TO authenticated
    USING ((select private.is_admin_or_manager()) OR (select private.is_staff()) OR (select private.is_kitchen()));

-- U. order_items
DROP POLICY IF EXISTS select_order_items ON public.order_items;
DROP POLICY IF EXISTS insert_order_items ON public.order_items;
DROP POLICY IF EXISTS update_order_items ON public.order_items;

CREATE POLICY select_order_items ON public.order_items
    FOR SELECT TO authenticated
    USING ((select private.is_admin_or_manager()) OR (select private.is_staff()) OR (select private.is_kitchen()));

CREATE POLICY insert_order_items ON public.order_items
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_admin_or_manager()) OR (select private.is_staff()));

CREATE POLICY update_order_items ON public.order_items
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()) OR (select private.is_staff()))
    WITH CHECK ((select private.is_admin_or_manager()) OR (select private.is_staff()));

-- V. order_charges
DROP POLICY IF EXISTS select_order_charges ON public.order_charges;
DROP POLICY IF EXISTS insert_order_charges ON public.order_charges;
DROP POLICY IF EXISTS update_order_charges ON public.order_charges;

CREATE POLICY select_order_charges ON public.order_charges
    FOR SELECT TO authenticated
    USING ((select private.is_admin_or_manager()) OR (select private.is_staff()) OR (select private.is_kitchen()));

CREATE POLICY insert_order_charges ON public.order_charges
    FOR INSERT TO authenticated
    WITH CHECK ((select private.is_admin_or_manager()) OR (select private.is_staff()));

CREATE POLICY update_order_charges ON public.order_charges
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()) OR (select private.is_staff()))
    WITH CHECK ((select private.is_admin_or_manager()) OR (select private.is_staff()));

-- W. notification_logs
DROP POLICY IF EXISTS select_notification_logs ON public.notification_logs;
DROP POLICY IF EXISTS update_notification_logs ON public.notification_logs;

CREATE POLICY select_notification_logs ON public.notification_logs
    FOR SELECT TO authenticated
    USING ((select private.is_admin_or_manager()));

CREATE POLICY update_notification_logs ON public.notification_logs
    FOR UPDATE TO authenticated
    USING ((select private.is_admin_or_manager()))
    WITH CHECK ((select private.is_admin_or_manager()));

-- X. admin_activity_logs
DROP POLICY IF EXISTS select_admin_activity_logs_owner ON public.admin_activity_logs;
DROP POLICY IF EXISTS select_admin_activity_logs_manager ON public.admin_activity_logs;

CREATE POLICY select_admin_activity_logs ON public.admin_activity_logs
    FOR SELECT TO authenticated
    USING ((select private.is_owner()) OR ((select private.is_manager()) AND admin_id = (select auth.uid())));

-- Y. email_logs
DROP POLICY IF EXISTS select_email_logs ON public.email_logs;

CREATE POLICY select_email_logs ON public.email_logs
    FOR SELECT TO authenticated
    USING ((select private.is_admin_or_manager()));

-- Z. push_subscriptions & push_notification_logs
DROP POLICY IF EXISTS select_own_push_subscriptions ON public.push_subscriptions;
DROP POLICY IF EXISTS insert_own_push_subscriptions ON public.push_subscriptions;
DROP POLICY IF EXISTS update_own_push_subscriptions ON public.push_subscriptions;
DROP POLICY IF EXISTS delete_own_push_subscriptions ON public.push_subscriptions;
DROP POLICY IF EXISTS select_push_notification_logs ON public.push_notification_logs;

CREATE POLICY select_own_push_subscriptions ON public.push_subscriptions
    FOR SELECT TO authenticated
    USING (user_id = (select auth.uid()));

CREATE POLICY insert_own_push_subscriptions ON public.push_subscriptions
    FOR INSERT TO authenticated
    WITH CHECK (user_id = (select auth.uid()));

CREATE POLICY update_own_push_subscriptions ON public.push_subscriptions
    FOR UPDATE TO authenticated
    USING (user_id = (select auth.uid()))
    WITH CHECK (user_id = (select auth.uid()));

CREATE POLICY delete_own_push_subscriptions ON public.push_subscriptions
    FOR DELETE TO authenticated
    USING (user_id = (select auth.uid()));

CREATE POLICY select_push_notification_logs ON public.push_notification_logs
    FOR SELECT TO authenticated
    USING ((select private.is_admin_or_manager()));

-- AA. table_sessions & reviews
DROP POLICY IF EXISTS "Admin full access to table_sessions" ON public.table_sessions;

CREATE POLICY "Admin full access to table_sessions" ON public.table_sessions
    FOR ALL TO authenticated
    USING ((select private.is_admin_or_manager()) OR (select private.is_staff()) OR (select private.is_kitchen()))
    WITH CHECK ((select private.is_admin_or_manager()) OR (select private.is_staff()) OR (select private.is_kitchen()));

DROP POLICY IF EXISTS "Admins can read all reviews" ON public.reviews;

-- AB. storage.objects
DROP POLICY IF EXISTS "Owner/Manager Upload Objects" ON storage.objects;
DROP POLICY IF EXISTS "Owner/Manager Update Objects" ON storage.objects;
DROP POLICY IF EXISTS "Owner/Manager Delete Objects" ON storage.objects;

CREATE POLICY "Owner/Manager Upload Objects"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id IN ('menu-images', 'site-images', 'gallery-images')
  AND (select private.is_admin_or_manager())
);

CREATE POLICY "Owner/Manager Update Objects"
ON storage.objects FOR UPDATE
TO authenticated
USING (
  bucket_id IN ('menu-images', 'site-images', 'gallery-images')
  AND (select private.is_admin_or_manager())
)
WITH CHECK (
  bucket_id IN ('menu-images', 'site-images', 'gallery-images')
  AND (select private.is_admin_or_manager())
);

CREATE POLICY "Owner/Manager Delete Objects"
ON storage.objects FOR DELETE
TO authenticated
USING (
  bucket_id IN ('menu-images', 'site-images', 'gallery-images')
  AND (select private.is_admin_or_manager())
);

-- ==============================================================================
-- 4. DROP EXPOSED PUBLIC ROLE HELPERS (ALL DEPENDENCIES NOW USE private.*)
-- ==============================================================================
DROP FUNCTION IF EXISTS public.is_owner();
DROP FUNCTION IF EXISTS public.is_manager();
DROP FUNCTION IF EXISTS public.is_kitchen();
DROP FUNCTION IF EXISTS public.is_staff();
DROP FUNCTION IF EXISTS public.is_admin_or_manager();
DROP FUNCTION IF EXISTS public.has_admin_access();

-- ==============================================================================
-- 5. DROP DUPLICATE INDEX & ADD COVERING FOREIGN KEY INDEXES
-- ==============================================================================
DROP INDEX IF EXISTS public.idx_contact_inquiries_status_created;

CREATE INDEX IF NOT EXISTS idx_categories_deleted_by ON public.categories(deleted_by);
CREATE INDEX IF NOT EXISTS idx_contact_inquiries_replied_by ON public.contact_inquiries(replied_by);
CREATE INDEX IF NOT EXISTS idx_delivery_fee_rules_updated_by ON public.delivery_fee_rules(updated_by);
CREATE INDEX IF NOT EXISTS idx_delivery_postal_codes_zone_id ON public.delivery_postal_codes(zone_id);
CREATE INDEX IF NOT EXISTS idx_email_action_tokens_used_by ON public.email_action_tokens(used_by);
CREATE INDEX IF NOT EXISTS idx_holiday_closures_updated_by ON public.holiday_closures(updated_by);
CREATE INDEX IF NOT EXISTS idx_media_assets_uploaded_by ON public.media_assets(uploaded_by);
CREATE INDEX IF NOT EXISTS idx_menu_item_packaging_rules_rule_id ON public.menu_item_packaging_rules(packaging_fee_rule_id);
CREATE INDEX IF NOT EXISTS idx_menu_items_deleted_by ON public.menu_items(deleted_by);
CREATE INDEX IF NOT EXISTS idx_notification_logs_contact_inquiry_id ON public.notification_logs(related_contact_inquiry_id);
CREATE INDEX IF NOT EXISTS idx_notification_logs_order_id ON public.notification_logs(related_order_id);
CREATE INDEX IF NOT EXISTS idx_notification_logs_reservation_id ON public.notification_logs(related_reservation_id);
CREATE INDEX IF NOT EXISTS idx_operational_status_updated_by ON public.operational_status(updated_by);
CREATE INDEX IF NOT EXISTS idx_order_items_menu_item_id ON public.order_items(menu_item_id);
CREATE INDEX IF NOT EXISTS idx_order_status_events_changed_by ON public.order_status_events(changed_by);
CREATE INDEX IF NOT EXISTS idx_orders_created_by_admin_id ON public.orders(created_by_admin_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON public.orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_packaging_fee_rules_updated_by ON public.packaging_fee_rules(updated_by);
CREATE INDEX IF NOT EXISTS idx_push_notification_logs_recipient_user_id ON public.push_notification_logs(recipient_user_id);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id ON public.push_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_reservation_status_events_changed_by ON public.reservation_status_events(changed_by);
CREATE INDEX IF NOT EXISTS idx_reservations_created_by_admin_id ON public.reservations(created_by_admin_id);
CREATE INDEX IF NOT EXISTS idx_reservations_customer_id ON public.reservations(customer_id);
CREATE INDEX IF NOT EXISTS idx_service_hours_updated_by ON public.service_hours(updated_by);
CREATE INDEX IF NOT EXISTS idx_site_content_updated_by ON public.site_content(updated_by);
CREATE INDEX IF NOT EXISTS idx_system_settings_updated_by ON public.system_settings(updated_by);
