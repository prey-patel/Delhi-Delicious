-- ==============================================================================
-- PRODUCTION HARDENING MIGRATION (INCREMENTAL)
-- Preserves all existing records, orders, reservations, tokens, and QR codes.
-- Do not apply to production without owner review and approval.
-- ==============================================================================

-- 1. Fix Kitchen & Staff Order Permission Trigger (`check_order_update_permissions`)
CREATE OR REPLACE FUNCTION public.check_order_update_permissions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF private.is_kitchen() THEN
    -- Kitchen cannot change financial, payment, customer, or delivery metadata columns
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

    -- Prevent re-opening or mutating void/finished states
    IF OLD.status IN ('cancelled'::order_status, 'rejected'::order_status, 'completed'::order_status) THEN
      RAISE EXCEPTION 'Cannot transition a closed or cancelled order from status %.', OLD.status;
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NEW.status = 'preparing'::order_status AND OLD.status = 'approved'::order_status THEN
        -- Allowed: approved -> preparing for delivery, takeaway, and dine_in
      ELSIF NEW.status = 'ready_for_pickup'::order_status
        AND OLD.status IN ('approved'::order_status, 'preparing'::order_status)
        AND OLD.order_type IN ('takeaway'::order_type, 'delivery'::order_type, 'dine_in'::order_type)
      THEN
        -- Allowed: approved|preparing -> ready_for_pickup across takeaway, delivery (driver handoff), and dine_in (serving)
      ELSE
        RAISE EXCEPTION 'Kitchen staff is not allowed to transition order status from % to %.', OLD.status, NEW.status;
      END IF;
    END IF;
  END IF;

  IF private.is_staff() THEN
    -- Prevent re-opening void/finished states
    IF OLD.status IN ('cancelled'::order_status, 'rejected'::order_status, 'completed'::order_status)
       AND NEW.status IS DISTINCT FROM OLD.status
    THEN
      RAISE EXCEPTION 'Staff members cannot transition a closed or cancelled order from status %.', OLD.status;
    END IF;

    IF OLD.total_amount IS DISTINCT FROM NEW.total_amount OR
       OLD.items_subtotal IS DISTINCT FROM NEW.items_subtotal OR
       OLD.delivery_fee IS DISTINCT FROM NEW.delivery_fee OR
       OLD.packaging_total IS DISTINCT FROM NEW.packaging_total OR
       OLD.other_charges_total IS DISTINCT FROM NEW.other_charges_total OR
       OLD.discount_total IS DISTINCT FROM NEW.discount_total OR
       OLD.payment_method IS DISTINCT FROM NEW.payment_method
    THEN
      RAISE EXCEPTION 'Staff members are not allowed to modify order pricing or payment method fields.';
    END IF;

    IF OLD.payment_status IS DISTINCT FROM NEW.payment_status THEN
      -- Drivers may mark payment_status='paid' only while completing an unpaid delivery COD/Card order
      IF NOT (
        OLD.order_type = 'delivery'::order_type
        AND OLD.status = 'out_for_delivery'::order_status
        AND NEW.status = 'completed'::order_status
        AND OLD.payment_status = 'pending'::payment_status
        AND NEW.payment_status = 'paid'::payment_status
        AND OLD.payment_method IN ('cash_on_delivery'::payment_method, 'card_on_delivery'::payment_method)
      ) THEN
        RAISE EXCEPTION 'Staff members are only allowed to confirm pay-on-delivery collection upon delivery completion.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 2. Expand independent rate limiting categories
DO $$
DECLARE
  constraint_name text;
BEGIN
  SELECT c.conname INTO constraint_name
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  JOIN pg_namespace n ON t.relnamespace = n.oid
  WHERE n.nspname = 'public'
    AND t.relname = 'rate_limits'
    AND c.contype = 'c';

  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.rate_limits DROP CONSTRAINT %I', constraint_name);
  END IF;
END
$$;

ALTER TABLE public.rate_limits
  ADD CONSTRAINT rate_limits_action_type_check CHECK (
    action_type IN (
      'contact',
      'order',
      'reservation',
      'order_status_lookup',
      'reservation_status_lookup',
      'delivery_fee',
      'address_autocomplete',
      'reverse_geocode',
      'review',
      'table_service'
    )
  );

-- 3. Distinguish free delivery (delivery_fee = 0, allow) from unresolved/contact rules
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS delivery_zone_action text NOT NULL DEFAULT 'allow'
  CHECK (delivery_zone_action IN ('allow', 'contact', 'contact_restaurant', 'block', 'unresolved'));

-- 4. Atomic Order & Reservation Email Action RPCs (validate BEFORE consuming token)
CREATE OR REPLACE FUNCTION public.process_order_email_action(
  p_token_hash text,
  p_action text,
  p_eta_minutes integer DEFAULT NULL,
  p_rejection_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_token public.email_action_tokens%ROWTYPE;
  v_order_id uuid;
  v_order_status public.order_status;
  v_now timestamptz := now();
BEGIN
  IF p_action NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Invalid action.';
  END IF;

  IF p_action = 'approve' AND (p_eta_minutes IS NULL OR p_eta_minutes < 1 OR p_eta_minutes > 360) THEN
    RAISE EXCEPTION 'Please select a valid estimated duration (between 1 and 360 minutes).';
  END IF;

  SELECT * INTO v_token
  FROM public.email_action_tokens
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND OR v_token.used_at IS NOT NULL OR v_token.expires_at < v_now THEN
    RAISE EXCEPTION 'This action link was already used or expired.';
  END IF;

  IF v_token.entity_type <> 'order' OR v_token.action <> p_action THEN
    RAISE EXCEPTION 'Invalid token scope.';
  END IF;

  SELECT id, status INTO v_order_id, v_order_status
  FROM public.orders
  WHERE id = v_token.entity_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  IF v_order_status <> 'pending'::public.order_status THEN
    RAISE EXCEPTION 'This request has already been processed.';
  END IF;

  IF p_action = 'approve' THEN
    UPDATE public.orders
    SET status = 'approved'::public.order_status,
        estimated_time = v_now + make_interval(mins => p_eta_minutes),
        approved_at = v_now,
        updated_at = v_now
    WHERE id = v_order_id AND status = 'pending'::public.order_status;
  ELSE
    UPDATE public.orders
    SET status = 'rejected'::public.order_status,
        rejection_reason = NULLIF(btrim(COALESCE(p_rejection_reason, '')), ''),
        updated_at = v_now
    WHERE id = v_order_id AND status = 'pending'::public.order_status;
  END IF;

  UPDATE public.email_action_tokens
  SET used_at = v_now
  WHERE id = v_token.id AND used_at IS NULL;

  RETURN v_order_id;
END;
$$;

REVOKE ALL ON FUNCTION public.process_order_email_action(text, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_order_email_action(text, text, integer, text) TO service_role;

CREATE OR REPLACE FUNCTION public.process_reservation_email_action(
  p_token_hash text,
  p_action text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_token public.email_action_tokens%ROWTYPE;
  v_res_id uuid;
  v_res_status public.reservation_status;
  v_now timestamptz := now();
BEGIN
  IF p_action NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Invalid action.';
  END IF;

  SELECT * INTO v_token
  FROM public.email_action_tokens
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND OR v_token.used_at IS NOT NULL OR v_token.expires_at < v_now THEN
    RAISE EXCEPTION 'This action link was already used or expired.';
  END IF;

  IF v_token.entity_type <> 'reservation' OR v_token.action <> p_action THEN
    RAISE EXCEPTION 'Invalid token scope.';
  END IF;

  SELECT id, status INTO v_res_id, v_res_status
  FROM public.reservations
  WHERE id = v_token.entity_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reservation not found.';
  END IF;

  IF v_res_status <> 'pending'::public.reservation_status THEN
    RAISE EXCEPTION 'This request has already been processed.';
  END IF;

  UPDATE public.reservations
  SET status = CASE
        WHEN p_action = 'approve' THEN 'confirmed'::public.reservation_status
        ELSE 'rejected'::public.reservation_status
      END,
      updated_at = v_now
  WHERE id = v_res_id AND status = 'pending'::public.reservation_status;

  UPDATE public.email_action_tokens
  SET used_at = v_now
  WHERE id = v_token.id AND used_at IS NULL;

  RETURN v_res_id;
END;
$$;

REVOKE ALL ON FUNCTION public.process_reservation_email_action(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_reservation_email_action(text, text) TO service_role;

-- 5. Transactional Business RPCs (delivery rules, menu items + packaging, atomic order creation)
CREATE OR REPLACE FUNCTION public.replace_delivery_fee_rules(
  p_rules jsonb,
  p_updated_by uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rule jsonb;
  v_idx integer := 0;
BEGIN
  IF p_rules IS NULL OR jsonb_typeof(p_rules) <> 'array' THEN
    RAISE EXCEPTION 'Rules payload must be a JSON array.';
  END IF;

  LOCK TABLE public.delivery_fee_rules IN EXCLUSIVE MODE;
  DELETE FROM public.delivery_fee_rules;

  FOR v_rule IN SELECT * FROM jsonb_array_elements(p_rules) LOOP
    INSERT INTO public.delivery_fee_rules (
      name,
      min_distance_km,
      max_distance_km,
      fee_amount,
      rule_action,
      message_pl,
      message_en,
      is_active,
      display_order,
      updated_by
    ) VALUES (
      v_rule->>'name',
      (v_rule->>'min_distance_km')::numeric(5,2),
      NULLIF(v_rule->>'max_distance_km', '')::numeric(5,2),
      (v_rule->>'fee_amount')::numeric(10,2),
      (v_rule->>'rule_action')::public.rule_action_type,
      NULLIF(v_rule->>'message_pl', ''),
      NULLIF(v_rule->>'message_en', ''),
      COALESCE((v_rule->>'is_active')::boolean, true),
      COALESCE((v_rule->>'display_order')::integer, v_idx),
      p_updated_by
    );
    v_idx := v_idx + 1;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_delivery_fee_rules(jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_delivery_fee_rules(jsonb, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.save_menu_item_with_packaging(
  p_item_id uuid,
  p_item jsonb,
  p_packaging_rules jsonb DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_item_id uuid := p_item_id;
  v_rule jsonb;
BEGIN
  IF v_item_id IS NULL THEN
    INSERT INTO public.menu_items (
      category_id, name_pl, name_en, description_pl, description_en,
      price, image_url, is_available, is_active, is_vegetarian,
      is_vegan, is_gluten_free, spiciness, allergens, display_order,
      is_chef_special, is_popular, is_new
    ) VALUES (
      (p_item->>'category_id')::uuid,
      p_item->>'name_pl',
      p_item->>'name_en',
      NULLIF(p_item->>'description_pl', ''),
      NULLIF(p_item->>'description_en', ''),
      (p_item->>'price')::numeric(10,2),
      NULLIF(p_item->>'image_url', ''),
      COALESCE((p_item->>'is_available')::boolean, true),
      COALESCE((p_item->>'is_active')::boolean, true),
      COALESCE((p_item->>'is_vegetarian')::boolean, false),
      COALESCE((p_item->>'is_vegan')::boolean, false),
      COALESCE((p_item->>'is_gluten_free')::boolean, false),
      COALESCE((p_item->>'spiciness')::integer, 0),
      ARRAY(SELECT jsonb_array_elements_text(COALESCE(p_item->'allergens', '[]'::jsonb))),
      COALESCE((p_item->>'display_order')::integer, 0),
      COALESCE((p_item->>'is_chef_special')::boolean, false),
      COALESCE((p_item->>'is_popular')::boolean, false),
      COALESCE((p_item->>'is_new')::boolean, false)
    )
    RETURNING id INTO v_item_id;
  ELSE
    UPDATE public.menu_items
    SET
      category_id = (p_item->>'category_id')::uuid,
      name_pl = p_item->>'name_pl',
      name_en = p_item->>'name_en',
      description_pl = NULLIF(p_item->>'description_pl', ''),
      description_en = NULLIF(p_item->>'description_en', ''),
      price = (p_item->>'price')::numeric(10,2),
      image_url = NULLIF(p_item->>'image_url', ''),
      is_available = COALESCE((p_item->>'is_available')::boolean, true),
      is_active = COALESCE((p_item->>'is_active')::boolean, true),
      is_vegetarian = COALESCE((p_item->>'is_vegetarian')::boolean, false),
      is_vegan = COALESCE((p_item->>'is_vegan')::boolean, false),
      is_gluten_free = COALESCE((p_item->>'is_gluten_free')::boolean, false),
      spiciness = COALESCE((p_item->>'spiciness')::integer, 0),
      allergens = ARRAY(SELECT jsonb_array_elements_text(COALESCE(p_item->'allergens', '[]'::jsonb))),
      display_order = COALESCE((p_item->>'display_order')::integer, 0),
      is_chef_special = COALESCE((p_item->>'is_chef_special')::boolean, false),
      is_popular = COALESCE((p_item->>'is_popular')::boolean, false),
      is_new = COALESCE((p_item->>'is_new')::boolean, false),
      updated_at = now()
    WHERE id = v_item_id AND is_deleted = false;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Menu item not found.';
    END IF;
  END IF;

  IF p_packaging_rules IS NOT NULL THEN
    DELETE FROM public.menu_item_packaging_rules WHERE menu_item_id = v_item_id;
    FOR v_rule IN SELECT * FROM jsonb_array_elements(p_packaging_rules) LOOP
      INSERT INTO public.menu_item_packaging_rules (
        menu_item_id,
        packaging_fee_rule_id,
        default_quantity,
        is_required
      ) VALUES (
        v_item_id,
        (v_rule->>'ruleId')::uuid,
        GREATEST(1, COALESCE((v_rule->>'quantity')::integer, 1)),
        true
      );
    END LOOP;
  END IF;

  RETURN v_item_id;
END;
$$;

REVOKE ALL ON FUNCTION public.save_menu_item_with_packaging(uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_menu_item_with_packaging(uuid, jsonb, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.create_order_atomic(
  p_order jsonb,
  p_items jsonb,
  p_charges jsonb DEFAULT '[]'::jsonb
)
RETURNS TABLE(id uuid, token uuid, reference_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_item jsonb;
  v_charge jsonb;
  v_idem text := NULLIF(p_order->>'idempotency_key', '');
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Order must contain at least one item.';
  END IF;

  IF v_idem IS NOT NULL THEN
    SELECT o.* INTO v_order FROM public.orders o WHERE o.idempotency_key = v_idem;
    IF FOUND THEN
      RETURN QUERY SELECT v_order.id, v_order.token, v_order.reference_code;
      RETURN;
    END IF;
  END IF;

  INSERT INTO public.orders (
    customer_name,
    customer_email,
    customer_phone,
    order_type,
    status,
    source,
    delivery_address,
    delivery_postal_code,
    delivery_city,
    delivery_latitude,
    delivery_longitude,
    route_distance_km,
    route_duration_car_minutes,
    route_duration_walk_minutes,
    route_provider,
    geocoding_status,
    delivery_geocoding_status,
    delivery_fee,
    delivery_zone_action,
    items_subtotal,
    packaging_total,
    other_charges_total,
    discount_total,
    total_amount,
    payment_status,
    payment_method,
    customer_language,
    customer_notes,
    admin_notes,
    manual_delivery_fee,
    send_customer_email,
    estimated_time,
    approved_at,
    table_id,
    table_session_id,
    idempotency_key,
    created_by_admin_id
  ) VALUES (
    p_order->>'customer_name',
    NULLIF(p_order->>'customer_email', ''),
    NULLIF(p_order->>'customer_phone', ''),
    (p_order->>'order_type')::public.order_type,
    COALESCE(NULLIF(p_order->>'status', ''), 'pending')::public.order_status,
    COALESCE(NULLIF(p_order->>'source', ''), 'website')::public.reservation_source,
    NULLIF(p_order->>'delivery_address', ''),
    NULLIF(p_order->>'delivery_postal_code', ''),
    NULLIF(p_order->>'delivery_city', ''),
    NULLIF(p_order->>'delivery_latitude', '')::numeric(9,6),
    NULLIF(p_order->>'delivery_longitude', '')::numeric(9,6),
    NULLIF(p_order->>'route_distance_km', '')::numeric(6,2),
    NULLIF(p_order->>'route_duration_car_minutes', '')::integer,
    NULLIF(p_order->>'route_duration_walk_minutes', '')::integer,
    NULLIF(p_order->>'route_provider', ''),
    COALESCE(NULLIF(p_order->>'geocoding_status', ''), 'pending')::public.geocoding_status_type,
    COALESCE(NULLIF(p_order->>'delivery_geocoding_status', ''), 'not_attempted'),
    COALESCE((p_order->>'delivery_fee')::numeric(10,2), 0.00),
    COALESCE(NULLIF(p_order->>'delivery_zone_action', ''), 'allow'),
    (p_order->>'items_subtotal')::numeric(10,2),
    COALESCE((p_order->>'packaging_total')::numeric(10,2), 0.00),
    COALESCE((p_order->>'other_charges_total')::numeric(10,2), 0.00),
    COALESCE((p_order->>'discount_total')::numeric(10,2), 0.00),
    (p_order->>'total_amount')::numeric(10,2),
    COALESCE(NULLIF(p_order->>'payment_status', ''), 'pending')::public.payment_status,
    (p_order->>'payment_method')::public.payment_method,
    COALESCE(NULLIF(p_order->>'customer_language', ''), 'pl'),
    NULLIF(p_order->>'customer_notes', ''),
    NULLIF(p_order->>'admin_notes', ''),
    COALESCE((p_order->>'manual_delivery_fee')::boolean, false),
    COALESCE((p_order->>'send_customer_email')::boolean, true),
    NULLIF(p_order->>'estimated_time', '')::timestamptz,
    NULLIF(p_order->>'approved_at', '')::timestamptz,
    NULLIF(p_order->>'table_id', '')::uuid,
    NULLIF(p_order->>'table_session_id', '')::uuid,
    v_idem,
    NULLIF(p_order->>'created_by_admin_id', '')::uuid
  )
  RETURNING * INTO v_order;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    INSERT INTO public.order_items (
      order_id,
      menu_item_id,
      item_name_pl,
      item_name_en,
      unit_price,
      quantity,
      line_total,
      customer_notes,
      allergens_snapshot,
      spice_level_snapshot
    ) VALUES (
      v_order.id,
      NULLIF(v_item->>'menu_item_id', '')::uuid,
      v_item->>'item_name_pl',
      v_item->>'item_name_en',
      (v_item->>'unit_price')::numeric(10,2),
      (v_item->>'quantity')::integer,
      (v_item->>'line_total')::numeric(10,2),
      NULLIF(v_item->>'customer_notes', ''),
      ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_item->'allergens_snapshot', '[]'::jsonb))),
      COALESCE((v_item->>'spice_level_snapshot')::integer, 0)
    );
  END LOOP;

  IF p_charges IS NOT NULL AND jsonb_typeof(p_charges) = 'array' THEN
    FOR v_charge IN SELECT * FROM jsonb_array_elements(p_charges) LOOP
      INSERT INTO public.order_charges (
        order_id,
        charge_type,
        label_pl,
        label_en,
        amount,
        quantity,
        total_amount
      ) VALUES (
        v_order.id,
        (v_charge->>'charge_type')::public.charge_type,
        v_charge->>'label_pl',
        v_charge->>'label_en',
        (v_charge->>'amount')::numeric(10,2),
        COALESCE((v_charge->>'quantity')::integer, 1),
        (v_charge->>'total_amount')::numeric(10,2)
      );
    END LOOP;
  END IF;

  RETURN QUERY SELECT v_order.id, v_order.token, v_order.reference_code;
END;
$$;

REVOKE ALL ON FUNCTION public.create_order_atomic(jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_atomic(jsonb, jsonb, jsonb) TO service_role;

-- 6. Prevent accidental table settlement of newly added or unfinished kitchen orders
DROP FUNCTION IF EXISTS public.settle_dining_visit(uuid);

CREATE FUNCTION public.settle_dining_visit(
  p_visit uuid,
  p_expected_order_ids uuid[] DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_unfinished_count integer;
  v_current_unpaid_ids uuid[];
  v_expected_sorted uuid[];
BEGIN
  PERFORM 1 FROM public.table_sessions WHERE id = p_visit AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Visit already closed';
  END IF;

  -- Lock all dine_in orders for this visit so new/concurrent orders cannot race past settlement
  PERFORM 1 FROM public.orders
  WHERE table_session_id = p_visit AND order_type = 'dine_in'
  FOR UPDATE;

  SELECT COUNT(*) INTO v_unfinished_count
  FROM public.orders
  WHERE table_session_id = p_visit
    AND order_type = 'dine_in'
    AND status IN ('pending', 'approved', 'preparing');

  IF v_unfinished_count > 0 THEN
    RAISE EXCEPTION 'Cannot settle table with unfinished kitchen or pending orders';
  END IF;

  IF p_expected_order_ids IS NOT NULL THEN
    SELECT COALESCE(array_agg(id ORDER BY id), ARRAY[]::uuid[]) INTO v_current_unpaid_ids
    FROM public.orders
    WHERE table_session_id = p_visit
      AND order_type = 'dine_in'
      AND status NOT IN ('cancelled', 'rejected')
      AND payment_status IS DISTINCT FROM 'paid';

    SELECT COALESCE(array_agg(x ORDER BY x), ARRAY[]::uuid[]) INTO v_expected_sorted
    FROM unnest(p_expected_order_ids) AS t(x);

    IF v_current_unpaid_ids IS DISTINCT FROM v_expected_sorted THEN
      RAISE EXCEPTION 'Orders for this table changed since last view. Refresh before settling.';
    END IF;
  END IF;

  UPDATE public.table_sessions
  SET status = 'closed',
      closed_at = now()
  WHERE id = p_visit AND status = 'active';

  UPDATE public.orders
  SET status = 'completed',
      completed_at = COALESCE(completed_at, now()),
      payment_status = 'paid',
      updated_at = now()
  WHERE table_session_id = p_visit
    AND order_type = 'dine_in'
    AND status IN ('ready_for_pickup', 'completed');
END;
$$;

REVOKE ALL ON FUNCTION public.settle_dining_visit(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_dining_visit(uuid, uuid[]) TO service_role;

NOTIFY pgrst, 'reload schema';
