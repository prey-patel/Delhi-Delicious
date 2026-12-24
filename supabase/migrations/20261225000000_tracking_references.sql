-- One display reference per record. UUIDs and private tracking tokens are unchanged.
set local lock_timeout = '4s';
alter table public.orders add column reference_code text unique;
alter table public.reservations add column reference_code text unique;

create function private.assign_tracking_reference() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  prefix text;
  candidate text;
  entropy bytea;
  taken boolean;
begin
  if tg_op = 'UPDATE' then
    if old.reference_code is not null then
      new.reference_code := old.reference_code;
      return new;
    end if;
  end if;
  if tg_table_name = 'reservations' then
    prefix := 'R';
  else
    prefix := case new.order_type when 'delivery' then 'D' when 'takeaway' then 'T' when 'dine_in' then 'Q' end;
  end if;
  for attempt in 1..16 loop
    entropy := uuid_send(gen_random_uuid());
    candidate := prefix || '-';
    for i in 0..5 loop
      candidate := candidate || substr(alphabet,1+(get_byte(entropy,i)%32),1);
    end loop;
    perform pg_advisory_xact_lock(90427,hashtext(candidate));
    if tg_table_name='reservations' then
      select exists(select 1 from public.reservations where reference_code=candidate) into taken;
    else
      select exists(select 1 from public.orders where reference_code=candidate) into taken;
    end if;
    if not taken then
      new.reference_code := candidate;
      return new;
    end if;
  end loop;
  raise exception 'Could not allocate a tracking reference';
end $$;
revoke all on function private.assign_tracking_reference() from public, anon, authenticated;
create trigger assign_tracking_reference before insert or update of reference_code on public.orders
for each row execute function private.assign_tracking_reference();
create trigger assign_tracking_reference before insert or update of reference_code on public.reservations
for each row execute function private.assign_tracking_reference();

-- Preserve historical timestamps during the one-time backfill under the DDL locks.
alter table public.orders disable trigger set_timestamp_orders;
alter table public.reservations disable trigger set_timestamp_reservations;
update public.orders set reference_code=null where reference_code is null;
update public.reservations set reference_code=null where reference_code is null;
alter table public.orders enable trigger set_timestamp_orders;
alter table public.reservations enable trigger set_timestamp_reservations;
alter table public.orders alter column reference_code set not null,
  add constraint order_reference_format check (reference_code ~ '^[DTQ]-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$');
alter table public.reservations alter column reference_code set not null,
  add constraint reservation_reference_format check (reference_code ~ '^R-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$');
notify pgrst, 'reload schema';
