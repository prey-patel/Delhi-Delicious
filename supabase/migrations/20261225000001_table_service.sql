-- A single shared check per table, even when two phones join simultaneously.
create unique index table_one_open_visit on public.table_sessions(table_id) where status='active';

create table public.table_service (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.table_sessions(id) on delete cascade,
  kind text not null check(kind in ('waiter','water','bill','feedback')),
  state text not null default 'waiting' check(state in ('waiting','accepted','done')),
  details jsonb not null default '{}',
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  handled_by uuid references auth.users(id) on delete set null
);
alter table public.table_service enable row level security;
revoke all on public.table_service from public, anon, authenticated;
grant select,insert,update on public.table_service to service_role;
create unique index table_service_one_request on public.table_service(session_id,kind)
  where state <> 'done' or kind='feedback';
create index table_service_recent on public.table_service(created_at desc);
create index table_service_session on public.table_service(session_id);

create function public.join_dining_visit(p_table uuid, p_token text, p_expected uuid, p_name text)
returns uuid language plpgsql set search_path='' as $$
declare visit uuid;
begin
  perform 1 from public.dining_tables where id=p_table and is_active and qr_token=p_token for update;
  if not found then return null; end if;
  select id into visit from public.table_sessions where table_id=p_table and status='active' for update;
  if p_expected is not null and p_expected is distinct from visit then return null; end if;
  if visit is null then
    insert into public.table_sessions(table_id,customer_name) values(p_table,p_name) returning id into visit;
  end if;
  return visit;
end $$;
revoke execute on function public.join_dining_visit from public,anon,authenticated;
grant execute on function public.join_dining_visit to service_role;

create function public.guard_dining_visit() returns trigger language plpgsql security definer set search_path='' as $$
declare visit uuid;
begin
  if tg_table_name='table_sessions' then
    update public.table_service set state='done',finished_at=now() where session_id=new.id and state<>'done';
    return new;
  elsif tg_table_name='orders' then
    if new.table_session_id is null then return new; end if;
    visit:=new.table_session_id;
  else
    if new.kind='feedback' then return new; end if;
    visit:=new.session_id;
  end if;
  perform 1 from public.table_sessions where id=visit and status='active' for update;
  if not found then raise exception 'Visit closed'; end if;
  if tg_table_name='table_service' then
    if exists(select from public.table_service where session_id=visit and kind=new.kind
        and created_at>now()-interval '30 seconds') then raise exception 'Please wait'; end if;
    if new.kind='bill' and (
      select coalesce(jsonb_agg(id order by id),'[]') from public.orders
      where table_session_id=visit and status not in ('cancelled','rejected') and payment_status is distinct from 'paid'
    ) is distinct from new.details->'ids' then raise exception 'Bill changed'; end if;
  elsif tg_table_name='orders' then
    if exists(select from public.table_service where session_id=visit and kind='bill' and state<>'done')
      then raise exception 'Bill requested'; end if;
  end if;
  return new;
end $$;
revoke execute on function public.guard_dining_visit from public,anon,authenticated;
create trigger end_table_service after update of status on public.table_sessions
  for each row when (new.status='closed') execute function public.guard_dining_visit();
create trigger check_table_service before insert on public.table_service
  for each row execute function public.guard_dining_visit();
create trigger check_dining_order before insert on public.orders
  for each row when (new.table_session_id is not null) execute function public.guard_dining_visit();

-- Closing and settling are one manager-confirmed transaction.
create function public.settle_dining_visit(p_visit uuid) returns void
language plpgsql set search_path='' as $$
begin
  update public.table_sessions set status='closed',closed_at=now() where id=p_visit and status='active';
  if not found then raise exception 'Visit already closed'; end if;
  update public.orders set status='completed',completed_at=coalesce(completed_at,now()),
    payment_status='paid',updated_at=now()
    where table_session_id=p_visit and order_type='dine_in'
      and status not in ('cancelled','rejected');
end $$;
revoke execute on function public.settle_dining_visit from public,anon,authenticated;
grant execute on function public.settle_dining_visit to service_role;
