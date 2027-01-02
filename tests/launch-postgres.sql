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
do $ declare k text; id uuid:=gen_random_uuid(); begin
 foreach k in array array['reservation','order'] loop
   insert into public.email_logs values(k,id,'pending','test@example.invalid','failed'),(k,id,'pending','test@example.invalid','queued');
   begin
     insert into public.email_logs values(k,id,'pending','test@example.invalid','sent');
     raise exception 'Duplicate claim accepted';
   exception when unique_violation then null; end;
 end loop;
end $;
rollback;
