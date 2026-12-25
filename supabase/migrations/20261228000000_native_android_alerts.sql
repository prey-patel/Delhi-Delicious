-- ==============================================================================
-- NATIVE ANDROID & PRODUCTION NOTIFICATION SYSTEM MIGRATION
-- Additive, idempotent migration preserving all existing website, web-push,
-- orders, reservations, and table service functionality.
-- ==============================================================================

-- 1. Ensure Realtime publication covers all live operational tables
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['order_items', 'reservations', 'contact_inquiries', 'table_service'] LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    END IF;
  END LOOP;
END
$$;

ALTER TABLE public.table_service REPLICA IDENTITY FULL;
ALTER TABLE public.reservations REPLICA IDENTITY FULL;

-- 2. Extend push_subscriptions for multi-transport (Web Push + Native Android FCM) & Device Health
ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS transport text NOT NULL DEFAULT 'webpush',
  ADD COLUMN IF NOT EXISTS platform text NOT NULL DEFAULT 'web',
  ADD COLUMN IF NOT EXISTS fcm_token text,
  ADD COLUMN IF NOT EXISTS app_version text,
  ADD COLUMN IF NOT EXISTS device_model text,
  ADD COLUMN IF NOT EXISTS os_version text,
  ADD COLUMN IF NOT EXISTS permission_status text NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS battery_exempt boolean,
  ADD COLUMN IF NOT EXISTS kds_always_on boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS kiosk_active boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_online boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_heartbeat_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_notification_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_acknowledged_at timestamptz;

ALTER TABLE public.push_subscriptions
  DROP CONSTRAINT IF EXISTS push_subscriptions_transport_check,
  ADD CONSTRAINT push_subscriptions_transport_check CHECK (transport IN ('webpush', 'fcm'));

ALTER TABLE public.push_subscriptions
  DROP CONSTRAINT IF EXISTS push_subscriptions_platform_check,
  ADD CONSTRAINT push_subscriptions_platform_check CHECK (platform IN ('web', 'android', 'ios'));

ALTER TABLE public.push_subscriptions
  DROP CONSTRAINT IF EXISTS push_subscriptions_permission_status_check,
  ADD CONSTRAINT push_subscriptions_permission_status_check CHECK (permission_status IN ('unknown', 'granted', 'denied', 'prompt'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_push_subscriptions_fcm_token
  ON public.push_subscriptions (fcm_token)
  WHERE fcm_token IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_active_heartbeat
  ON public.push_subscriptions (is_active, last_heartbeat_at DESC);

-- 3. Extend push_notification_logs with full lifecycle tracking
ALTER TABLE public.push_notification_logs
  ADD COLUMN IF NOT EXISTS transport text NOT NULL DEFAULT 'webpush',
  ADD COLUMN IF NOT EXISTS subscription_id uuid REFERENCES public.push_subscriptions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS queued_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS received_at timestamptz,
  ADD COLUMN IF NOT EXISTS displayed_at timestamptz,
  ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz,
  ADD COLUMN IF NOT EXISTS failed_at timestamptz,
  ADD COLUMN IF NOT EXISTS acknowledged_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delivery_attempts integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS next_retry_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_push_notification_logs_sub_created
  ON public.push_notification_logs (subscription_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_push_notification_logs_entity_status
  ON public.push_notification_logs (entity_id, status, created_at DESC);

-- 4. Update alert_runtime defaults (30s repeat, 60s manager escalation) & Kiosk PIN secrets
ALTER TABLE public.alert_runtime
  DROP CONSTRAINT IF EXISTS alert_runtime_interval_sec_check,
  ADD CONSTRAINT alert_runtime_interval_sec_check CHECK (interval_sec IN (15, 30, 45, 60, 120));

ALTER TABLE public.alert_runtime
  DROP CONSTRAINT IF EXISTS alert_runtime_owner_sec_check,
  ADD CONSTRAINT alert_runtime_owner_sec_check CHECK (owner_sec IN (30, 60, 90, 120, 180));

ALTER TABLE public.alert_runtime
  ALTER COLUMN interval_sec SET DEFAULT 30,
  ALTER COLUMN owner_sec SET DEFAULT 60;

ALTER TABLE public.alert_runtime
  ADD COLUMN IF NOT EXISTS kds_repeat_sec integer NOT NULL DEFAULT 30 CHECK (kds_repeat_sec IN (15, 30, 45, 60, 120)),
  ADD COLUMN IF NOT EXISTS vibration_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS default_volume integer NOT NULL DEFAULT 95 CHECK (default_volume BETWEEN 10 AND 100),
  ADD COLUMN IF NOT EXISTS kiosk_pin_hash text,
  ADD COLUMN IF NOT EXISTS kiosk_pin_salt text,
  ADD COLUMN IF NOT EXISTS kiosk_pin_updated_at timestamptz;

UPDATE public.alert_runtime
SET owner_sec = 60
WHERE singleton = true AND owner_sec = 90;

-- 5. Expand alert_jobs kinds for table service, delivery dispatch, and cross-device acknowledgment
ALTER TABLE public.alert_jobs
  DROP CONSTRAINT IF EXISTS alert_jobs_kind_check,
  ADD CONSTRAINT alert_jobs_kind_check CHECK (
    kind IN (
      'pending-admin',
      'approved-kds',
      'reservation',
      'order-cancelled',
      'reservation-cancelled',
      'table-service',
      'delivery-ready',
      'order-acknowledged',
      'test'
    )
  );

-- 6. Expand rate_limits action_type for Kiosk PIN unlock attempts
ALTER TABLE public.rate_limits
  DROP CONSTRAINT IF EXISTS rate_limits_action_type_check,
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
      'table_service',
      'kds_kiosk_unlock'
    )
  );

-- 7. Update staff alert queue trigger function to cover delivery-ready, table-service, and cross-device stop alerts
CREATE OR REPLACE FUNCTION public.queue_staff_alert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  kind_name text;
  should_ack boolean := false;
BEGIN
  IF tg_table_name = 'table_service' THEN
    IF new.kind = 'feedback' THEN
      RETURN new;
    END IF;
    IF tg_op = 'UPDATE' AND old.state IS NOT DISTINCT FROM new.state THEN
      RETURN new;
    END IF;
    DELETE FROM public.alert_jobs WHERE entity_id = new.id AND kind IN ('table-service', 'order-acknowledged');
    IF new.state = 'waiting' THEN
      INSERT INTO public.alert_jobs (entity_id, kind)
      VALUES (new.id, 'table-service')
      ON CONFLICT (entity_id, kind) DO UPDATE
        SET due_at = now(), started_at = now(), attempt = 0;
    ELSIF tg_op = 'UPDATE' AND old.state = 'waiting' AND new.state IN ('accepted', 'done') THEN
      INSERT INTO public.alert_jobs (entity_id, kind)
      VALUES (new.id, 'order-acknowledged')
      ON CONFLICT (entity_id, kind) DO UPDATE
        SET due_at = now(), started_at = now(), attempt = 0;
    END IF;
    RETURN new;
  END IF;

  IF tg_op = 'UPDATE' AND old.status IS NOT DISTINCT FROM new.status THEN
    RETURN new;
  END IF;

  DELETE FROM public.alert_jobs
  WHERE entity_id = new.id
    AND kind NOT IN ('test', 'order-acknowledged');

  IF tg_table_name = 'orders' THEN
    IF tg_op = 'UPDATE' AND old.status::text IN ('pending', 'approved', 'ready_for_pickup')
       AND new.status::text IS DISTINCT FROM old.status::text THEN
      should_ack := true;
    END IF;

    IF new.status::text = 'pending' THEN
      kind_name := 'pending-admin';
    ELSIF new.status::text = 'approved' THEN
      kind_name := 'approved-kds';
    ELSIF new.status::text = 'ready_for_pickup' AND new.order_type::text = 'delivery' THEN
      kind_name := 'delivery-ready';
    ELSIF new.status::text = 'cancelled' THEN
      kind_name := 'order-cancelled';
    END IF;
  ELSIF tg_table_name = 'reservations' THEN
    IF tg_op = 'UPDATE' AND old.status::text = 'pending' AND new.status::text IS DISTINCT FROM old.status::text THEN
      should_ack := true;
    END IF;

    IF new.status::text = 'pending' THEN
      kind_name := 'reservation';
    ELSIF new.status::text = 'cancelled' THEN
      kind_name := 'reservation-cancelled';
    END IF;
  END IF;

  IF should_ack THEN
    INSERT INTO public.alert_jobs (entity_id, kind)
    VALUES (new.id, 'order-acknowledged')
    ON CONFLICT (entity_id, kind) DO UPDATE
      SET due_at = now(), started_at = now(), attempt = 0;
  END IF;

  IF kind_name IS NOT NULL THEN
    INSERT INTO public.alert_jobs (entity_id, kind)
    VALUES (new.id, kind_name)
    ON CONFLICT (entity_id, kind) DO UPDATE
      SET due_at = now(), started_at = now(), attempt = 0;
  END IF;

  RETURN new;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Staff alert enqueue failed (%)', sqlstate;
  RETURN new;
END
$$;

REVOKE ALL ON FUNCTION public.queue_staff_alert() FROM public, anon, authenticated;

DROP TRIGGER IF EXISTS table_service_staff_alert ON public.table_service;
CREATE TRIGGER table_service_staff_alert
  AFTER INSERT OR UPDATE OF state ON public.table_service
  FOR EACH ROW EXECUTE FUNCTION public.queue_staff_alert();

-- 8. Update wake_staff_alerts() to prune stale jobs cleanly across all new alert kinds
CREATE OR REPLACE FUNCTION public.wake_staff_alerts() RETURNS void
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  ticket uuid;
  base_url text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.alert_jobs WHERE due_at <= now()) THEN
    RETURN;
  END IF;

  DELETE FROM public.alert_jobs j
  WHERE due_at <= now() AND (
    (kind IN ('order-cancelled', 'reservation-cancelled', 'test', 'order-acknowledged')
      AND started_at < now() - interval '3 minutes')
    OR (kind = 'reservation'
      AND (started_at < now() - interval '15 minutes'
           OR NOT EXISTS (SELECT 1 FROM public.reservations r WHERE r.id = j.entity_id AND r.status = 'pending')))
    OR (kind = 'pending-admin'
      AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = j.entity_id AND o.status = 'pending'))
    OR (kind = 'approved-kds'
      AND (started_at < now() - interval '60 minutes'
           OR NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = j.entity_id AND o.status = 'approved')))
    OR (kind = 'delivery-ready'
      AND (started_at < now() - interval '60 minutes'
           OR NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = j.entity_id AND o.status = 'ready_for_pickup')))
    OR (kind = 'table-service'
      AND (started_at < now() - interval '30 minutes'
           OR NOT EXISTS (SELECT 1 FROM public.table_service ts WHERE ts.id = j.entity_id AND ts.state = 'waiting')))
  );

  IF NOT EXISTS (
    SELECT 1 FROM public.push_subscriptions
    WHERE is_active AND (preferences ? 'version' OR transport = 'fcm')
  ) OR NOT EXISTS (SELECT 1 FROM public.alert_jobs WHERE due_at <= now()) THEN
    RETURN;
  END IF;

  UPDATE public.alert_runtime
  SET nonce = gen_random_uuid(), requested_at = now()
  WHERE nonce IS NULL OR requested_at < now() - interval '25 seconds'
  RETURNING nonce INTO ticket;

  IF ticket IS NULL THEN
    RETURN;
  END IF;

  -- Until custom domain DNS cutover is verified, keep scheduler webhook pinned to APP_BASE_URL / live Vercel endpoint
  base_url := 'https://delhi-delicious.vercel.app';

  PERFORM net.http_post(
    url := rtrim(base_url, '/') || '/api/staff-alerts',
    body := jsonb_build_object('ticket', ticket),
    timeout_milliseconds := 25000
  );
END
$$;

REVOKE ALL ON FUNCTION public.wake_staff_alerts() FROM public, anon, authenticated;

NOTIFY pgrst, 'reload schema';
