-- Run through the migration runner in a single transaction after preflight.
set local lock_timeout = '3s';
create extension if not exists btree_gist with schema extensions;
set local search_path = pg_catalog, public, extensions;

-- Guest paths are mediated by server actions. Preserve staff table access.
drop policy if exists "Public can read active dining tables" on public.dining_tables;
drop policy if exists "Public can insert table_sessions" on public.table_sessions;
drop policy if exists "Public can select active table_sessions" on public.table_sessions;
revoke all on public.table_sessions, public.dining_tables from anon;
drop policy if exists "Public can insert reviews" on public.reviews;
drop policy if exists "Public can read reviews by order" on public.reviews;
revoke all on public.reviews from anon;
revoke insert, update, delete, truncate, references, trigger on public.reviews from authenticated;
create policy team_review_read on public.reviews for select to authenticated
using ((select private.team_can('messages')));
-- Settings are served by get_public_system_settings via the server.
drop policy if exists select_system_settings_public on public.system_settings;
revoke all on public.system_settings from anon;
create policy team_settings_read on public.system_settings for select to authenticated
using ((select private.is_admin_or_manager()) or (select private.is_staff()) or (select private.is_kitchen()) or (select private.team_can('settings')));

-- Do not remove information or rewrite conflicting historic reservations.
-- Concurrent confirmations collide at the database, adjacent services may meet.
alter table public.reservations add constraint confirmed_slot_valid
 check (status <> 'confirmed' or table_id is null or
 (reservation_start_at is not null and reservation_end_at is not null and reservation_end_at > reservation_start_at));
alter table public.reservations add constraint confirmed_table_slot
 exclude using gist (table_id with =, tstzrange(reservation_start_at,reservation_end_at,'[)') with &&)
 where (status='confirmed' and table_id is not null);

create index if not exists promotion_sales_version_fk on public.promotion_sales(promotion_id,revision);
create index if not exists push_ack_actor_fk on public.push_notification_logs(acknowledged_by);
create index if not exists service_handler_fk on public.table_service(handled_by);

-- Optional override for an explicitly confirmed cash/card settlement.
-- The two-argument RPC remains intact for older clients and mixed rounds.
create function public.settle_dining_tender(p_visit uuid, p_expected_order_ids uuid[],
  p_method text, p_actor uuid) returns void language plpgsql security invoker
  set search_path = pg_catalog, public as $$
declare
  method public.orders.payment_method%type;
  affected integer;
begin
  if p_method is null or p_method not in ('cash_at_table','card_at_table')
     or coalesce(cardinality(p_expected_order_ids),0)=0
     or not exists(select 1 from public.team_access(array[p_actor]) where 'tables'=any(permissions))
  then raise exception 'Invalid settlement request'; end if;
  method := p_method;
  perform public.settle_dining_visit(p_visit,p_expected_order_ids);
  update public.orders set payment_method=method
    where table_session_id=p_visit and id=any(p_expected_order_ids) and order_type='dine_in'
      and status='completed' and payment_status='paid' and pos_cash is null and pos_card is null;
  get diagnostics affected = row_count;
  if affected <> cardinality(p_expected_order_ids) then raise exception 'Settlement changed'; end if;
  insert into public.team_audit(actor,event,subject,details)
    values(p_actor,'tables.settle',p_visit::text,jsonb_build_object('method',p_method,'orders',p_expected_order_ids));
end $$;
revoke all on function public.settle_dining_tender(uuid,uuid[],text,uuid) from public,anon,authenticated;
grant execute on function public.settle_dining_tender(uuid,uuid[],text,uuid) to service_role;
