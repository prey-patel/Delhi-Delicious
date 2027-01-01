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
using ((select private.is_admin_or_manager()));
-- Settings are served by get_public_system_settings via the server.
drop policy if exists select_system_settings_public on public.system_settings;
revoke all on public.system_settings from anon;
create policy team_settings_read on public.system_settings for select to authenticated
using ((select private.is_admin_or_manager()) or (select private.is_staff()) or (select private.is_kitchen()));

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
