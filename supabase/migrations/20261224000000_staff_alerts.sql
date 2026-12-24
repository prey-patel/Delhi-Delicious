-- Wake the application only when there is work. No permanent webhook secret.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

alter table public.push_subscriptions
  add column preferences jsonb not null default '{}',
  add column disabled_reason text;
revoke insert, update, delete on public.push_subscriptions from public, anon, authenticated;
grant select,insert,update,delete on public.push_subscriptions, public.push_notification_logs to service_role;

create table public.alert_jobs (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null,
  kind text not null check (kind in ('pending-admin','approved-kds','reservation','order-cancelled','reservation-cancelled','test')),
  started_at timestamptz not null default now(),
  due_at timestamptz not null default now(),
  attempt int not null default 0,
  unique(entity_id, kind)
);
create index alert_jobs_due on public.alert_jobs(due_at);
create table public.alert_runtime (
  singleton boolean primary key default true check(singleton),
  interval_sec int not null default 30 check(interval_sec in (30,45,60,120)),
  owner_sec int not null default 90 check(owner_sec in (60,90,120,180)),
  nonce uuid,
  requested_at timestamptz,
  last_run timestamptz
);
insert into public.alert_runtime default values;
alter table public.alert_jobs enable row level security;
alter table public.alert_runtime enable row level security;
revoke all on public.alert_jobs, public.alert_runtime from public, anon, authenticated;
grant select,insert,update,delete on public.alert_jobs to service_role;
grant select,update on public.alert_runtime to service_role;

create function public.queue_staff_alert() returns trigger
language plpgsql security definer set search_path='' as $$
declare kind_name text;
begin
  if tg_op='UPDATE' and old.status is not distinct from new.status then return new; end if;
  delete from public.alert_jobs where entity_id=new.id and kind<>'test';
  if tg_table_name='orders' and new.status::text='pending' then
    kind_name:='pending-admin';
  elsif tg_table_name='orders' and new.status::text='approved' then
    kind_name:='approved-kds';
  elsif tg_table_name='reservations' and new.status::text='pending' then
    kind_name:='reservation';
  elsif new.status::text='cancelled' then
    kind_name:=case when tg_table_name='orders' then 'order-cancelled' else 'reservation-cancelled' end;
  end if;
  if kind_name is not null then
    insert into public.alert_jobs(entity_id,kind) values(new.id,kind_name);
  end if;
  return new;
exception when others then
  raise warning 'Staff alert enqueue failed (%)',sqlstate;
  return new;
end $$;
revoke all on function public.queue_staff_alert() from public,anon,authenticated;
create trigger orders_staff_alert after insert or update of status on public.orders
  for each row execute function public.queue_staff_alert();
create trigger reservations_staff_alert after insert or update of status on public.reservations
  for each row execute function public.queue_staff_alert();

create function public.wake_staff_alerts() returns void
language plpgsql set search_path='' as $$
declare ticket uuid;
begin
  if not exists(select from public.alert_jobs where due_at<=now()) then return; end if;
  delete from public.alert_jobs j where due_at<=now() and (
    (kind <> 'pending-admin' and started_at < now()-interval '10 minutes')
    or (kind='pending-admin' and not exists(select from public.orders o where o.id=j.entity_id and o.status='pending'))
  );
  if not exists(select from public.push_subscriptions where is_active and preferences ? 'version')
     or not exists(select from public.alert_jobs where due_at<=now()) then return; end if;
  update public.alert_runtime set nonce=gen_random_uuid(), requested_at=now()
    where nonce is null or requested_at < now()-interval '30 seconds' returning nonce into ticket;
  if ticket is null then return; end if;
  perform net.http_post(
    url:='https://delhi-delicious.vercel.app/api/staff-alerts',
    body:=jsonb_build_object('ticket',ticket),timeout_milliseconds:=25000);
end $$;
revoke all on function public.wake_staff_alerts() from public,anon,authenticated;
select cron.schedule('delhi-staff-alerts','5 seconds','select public.wake_staff_alerts()');
select cron.schedule('delhi-alert-cleanup','10 2 * * *',$job$
  delete from public.push_notification_logs where metadata ? 'phase1' and created_at<now()-interval '30 days';
  delete from cron.job_run_details where jobid in
    (select jobid from cron.job where jobname='delhi-staff-alerts') and start_time<now()-interval '2 days';
$job$);
