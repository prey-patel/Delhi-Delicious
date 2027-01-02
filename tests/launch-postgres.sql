-- Disposable CI database only. Do not execute against Supabase.
\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database() <> 'dd_fixture' then raise exception 'Fixture database required'; end if;
end $$;
create schema private;
create schema extensions;
create role anon;
create role authenticated;
create role service_role;
create function private.team_can(text) returns boolean language sql as $$select $1='messages'$$;
create function private.is_admin_or_manager() returns boolean language sql as $$select false$$;
create function private.is_staff() returns boolean language sql as $$select false$$;
create function private.is_kitchen() returns boolean language sql as $$select false$$;
create table public.dining_tables (id uuid);
create table public.table_sessions(id uuid);
create table public.reviews(id uuid);
create table public.system_settings(id uuid);
alter table public.reviews enable row level security;
create policy "Public can read reviews by order" on public.reviews for select to anon,authenticated using(true);
grant all on public.table_sessions,public.dining_tables,public.reviews,public.system_settings to anon,authenticated;
create table public.reservations(table_id uuid,status text,reservation_start_at timestamptz,reservation_end_at timestamptz);
create table public.promotion_sales(promotion_id uuid,revision int);
create table public.push_notification_logs(acknowledged_by uuid);
create table public.table_service(handled_by uuid);
create type public.payment_method as enum('cash_at_table','card_at_table');
create table public.orders(id uuid, table_session_id uuid,order_type text,status text,payment_status text,payment_method public.payment_method,pos_cash numeric,pos_card numeric);
create table public.team_audit(actor uuid,event text,subject text,details jsonb);
create function public.team_access(uuid[]) returns table(permissions text[]) language sql as $$select array['tables']::text[]$$;
create function public.settle_dining_visit(uuid,uuid[]) returns void language sql as $$
 update public.orders set status='completed',payment_status='paid' where table_session_id=$1 and id=any($2)
$$;
\ir ../supabase/migrations/20270101210000_launch_integrity.sql
do $$
declare
 t uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); v uuid:=gen_random_uuid();
begin
 if has_table_privilege('anon','public.table_sessions','INSERT') or has_table_privilege('anon','public.dining_tables','SELECT')
   or has_table_privilege('anon','public.reviews','SELECT') or has_table_privilege('anon','public.system_settings','SELECT')
   or has_table_privilege('authenticated','public.reviews','INSERT')
   or has_function_privilege('authenticated','public.settle_dining_tender(uuid,uuid[],text,uuid)','execute')
 then raise exception 'Guest permissions not restricted'; end if;
 insert into public.reservations values(t,'confirmed',now(),now()+interval '1h'),(t,'confirmed',now()+interval '1h',now()+interval '2h'),(t,'pending',now(),now()+interval '1h');
 begin
   insert into public.reservations values(t,'confirmed',now(),now()+interval '10 minutes');
   raise exception 'Overlapping confirmation accepted';
 exception when exclusion_violation then null; end;
 insert into public.orders values(o,v,'dine_in','ready_for_pickup','pending','card_at_table',null,null);
 begin
   perform public.settle_dining_tender(v,array[o,gen_random_uuid()],'cash_at_table',t);
   raise exception 'Stale bill allowed';
 exception when raise_exception then if sqlerrm<>'Settlement changed' then raise; end if; end;
 if exists(select from public.orders where payment_status='paid') then raise exception 'Partial receipt'; end if;
 perform public.settle_dining_tender(v,array[o],'cash_at_table',t);
 if not exists(select from public.orders where payment_method='cash_at_table' and payment_status='paid')
   or (select count(*) from public.team_audit)<>1 then raise exception 'Missing tender or audit'; end if;
end $$;
create table public.email_logs(entity_type text,entity_id uuid,template_key text,recipient_email text,status text);
\ir ../supabase/migrations/20270101212000_mail_claims.sql
do $$ declare k text; id uuid:=gen_random_uuid(); begin
 foreach k in array array['reservation','order'] loop
   insert into public.email_logs values(k,id,'pending','test@example.invalid','failed'),(k,id,'pending','test@example.invalid','queued');
   begin
     insert into public.email_logs values(k,id,'pending','test@example.invalid','sent');
     raise exception 'Duplicate claim accepted';
   exception when unique_violation then null; end;
 end loop;
end $$;
alter table reservations add column id uuid;
alter table table_service add column id uuid, add column state text;
create table alert_jobs(due_at timestamptz,kind text,started_at timestamptz,entity_id uuid);
create table workforce_sites(enabled boolean,next_run timestamptz);
create table alert_runtime(nonce uuid,last_run timestamptz,requested_at timestamptz);
create table push_subscriptions(is_active boolean,preferences jsonb,transport text);
create schema net;
create table public.mock_http(ticket uuid);
create function net.http_post(url text,body jsonb,timeout_milliseconds int) returns void language sql as $$
 insert into public.mock_http values ((body->>'ticket')::uuid)
$$;
create function public.wake_staff_alerts() returns void language plpgsql as $$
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
\ir ../supabase/migrations/20270101211000_workforce_wake.sql
insert into alert_runtime default values;
select wake_staff_alerts();
do $$ begin
 if exists(select from mock_http) then raise exception 'Unexpected idle request'; end if;
 insert into workforce_sites values(true,now());
 perform wake_staff_alerts();
 perform wake_staff_alerts();
 if (select count(*) from mock_http)<>1 then raise exception 'Quiet wake missing or duplicated'; end if;
end $$;
\if :{?disposable_ci}
commit;
\else
rollback;
\endif
