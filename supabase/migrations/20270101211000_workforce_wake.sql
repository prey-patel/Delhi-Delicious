-- Preserve the existing five-second alert scheduler and nonce validation.
-- Reminders also need a wake on quiet days, including email-only deployments.
do $$ begin
  if (select md5(prosrc) from pg_proc where oid='public.wake_staff_alerts()'::regprocedure)
      is distinct from 'b2e907c1b94fb34c76ca62a599900132'
  then raise exception 'Scheduler changed. Review before migration.'; end if;
end $$;
CREATE OR REPLACE FUNCTION public.wake_staff_alerts() RETURNS void
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  ticket uuid;
  base_url text;
  workforce_due boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.workforce_sites WHERE enabled AND (next_run IS NULL OR next_run<=now())
  ) AND EXISTS (
    SELECT 1 FROM public.alert_runtime WHERE last_run IS NULL OR last_run<=now()-interval '60 seconds'
  ) INTO workforce_due;
  IF NOT workforce_due AND NOT EXISTS (SELECT 1 FROM public.alert_jobs WHERE due_at <= now()) THEN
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

  IF NOT workforce_due AND (NOT EXISTS (
    SELECT 1 FROM public.push_subscriptions
    WHERE is_active AND (preferences ? 'version' OR transport = 'fcm')
  ) OR NOT EXISTS (SELECT 1 FROM public.alert_jobs WHERE due_at <= now())) THEN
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

