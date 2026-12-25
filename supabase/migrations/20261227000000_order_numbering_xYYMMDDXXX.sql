-- Upgrade order and reservation tracking references to XYYMMDDXXX format
-- Prefixes: T (takeaway), D (delivery), Q (QR dine-in), M (manual), P (phone), C (catering), R (reservation)
-- Preserves all historical X-YYYYYY records and internal UUIDs while enforcing DB-level uniqueness.

set local lock_timeout = '4s';

alter type public.reservation_source add value if not exists 'catering';

-- Unbiased 3-char suffix generator using Europe/Warsaw YYMMDD (excludes 0, O, 1, I, L)
create or replace function private.generate_tracking_reference(
  p_prefix text,
  p_ts timestamptz default now()
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  alpha_len constant integer := 31;
  max_valid_byte constant integer := 248; -- 31 * 8 for modulo bias elimination
  yymmdd text;
  suffix text := '';
  entropy bytea;
  idx integer := 0;
  b integer;
begin
  if p_prefix not in ('T', 'D', 'Q', 'M', 'P', 'C', 'R') then
    raise exception 'Invalid tracking reference prefix: %', p_prefix;
  end if;

  yymmdd := to_char(coalesce(p_ts, now()) at time zone 'Europe/Warsaw', 'YYMMDD');

  while length(suffix) < 3 loop
    -- Built-in pg_catalog CSPRNG bytes; skip UUIDv4 version/variant bytes at positions 6 and 8
    entropy := uuid_send(gen_random_uuid());
    idx := 0;
    while idx < 16 and length(suffix) < 3 loop
      b := get_byte(entropy, idx);
      if idx <> 6 and idx <> 8 and b < max_valid_byte then
        suffix := suffix || substr(alphabet, 1 + (b % alpha_len), 1);
      end if;
      idx := idx + 1;
    end loop;
  end loop;

  return p_prefix || yymmdd || suffix;
end
$$;

revoke all on function private.generate_tracking_reference(text, timestamptz) from public, anon, authenticated;

create or replace function private.assign_tracking_reference()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  prefix text;
  candidate text;
  taken boolean;
  new_order_rx constant text := '^[TDQMPC][0-9]{2}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{3}$';
  new_res_rx constant text := '^R[0-9]{2}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{3}$';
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
    if new.order_type::text = 'catering' or coalesce(new.source::text, '') = 'catering' then
      prefix := 'C';
    elsif new.order_type::text = 'dine_in' then
      prefix := 'Q';
    elsif coalesce(new.source::text, '') = 'phone' then
      prefix := 'P';
    elsif coalesce(new.source::text, '') in ('admin', 'walk_in') then
      prefix := 'M';
    elsif new.order_type::text = 'delivery' then
      prefix := 'D';
    else
      prefix := 'T';
    end if;
  end if;

  -- Preserve server-side generated XYYMMDDXXX when provided; DB UNIQUE constraint enforces deduplication
  if new.reference_code is not null and length(trim(new.reference_code)) > 0 then
    new.reference_code := upper(trim(new.reference_code));
    if tg_table_name = 'reservations' then
      if new.reference_code !~ new_res_rx then
        raise exception 'Invalid reservation reference format: %', new.reference_code;
      end if;
    else
      if new.reference_code !~ new_order_rx then
        raise exception 'Invalid order reference format: %', new.reference_code;
      end if;
    end if;
    return new;
  end if;

  for attempt in 1..32 loop
    candidate := private.generate_tracking_reference(prefix, coalesce(new.created_at, now()));
    perform pg_advisory_xact_lock(90427, hashtext(candidate));
    if tg_table_name = 'reservations' then
      select exists(select 1 from public.reservations where reference_code = candidate) into taken;
    else
      select exists(select 1 from public.orders where reference_code = candidate) into taken;
    end if;
    if not taken then
      new.reference_code := candidate;
      return new;
    end if;
  end loop;

  raise exception 'Could not allocate a unique tracking reference';
end
$$;

revoke all on function private.assign_tracking_reference() from public, anon, authenticated;

-- Allow both historical (X-YYYYYY) and new (XYYMMDDXXX) formats so existing records stay intact
alter table public.orders drop constraint if exists order_reference_format;
alter table public.orders
  add constraint order_reference_format check (
    reference_code ~ '^[TDQMPC][0-9]{2}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{3}$'
    or reference_code ~ '^[DTQ]-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$'
  );

alter table public.reservations drop constraint if exists reservation_reference_format;
alter table public.reservations
  add constraint reservation_reference_format check (
    reference_code ~ '^R[0-9]{2}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{3}$'
    or reference_code ~ '^R-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$'
  );

-- Update atomic order creation RPC to accept server-generated reference_code when passed
create or replace function public.create_order_atomic(
  p_order jsonb,
  p_items jsonb,
  p_charges jsonb default '[]'::jsonb
)
returns table(id uuid, token uuid, reference_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%ROWTYPE;
  v_item jsonb;
  v_charge jsonb;
  v_idem text := nullif(p_order->>'idempotency_key', '');
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Order must contain at least one item.';
  end if;

  if v_idem is not null then
    select o.* into v_order from public.orders o where o.idempotency_key = v_idem;
    if found then
      return query select v_order.id, v_order.token, v_order.reference_code;
      return;
    end if;
  end if;

  insert into public.orders (
    reference_code,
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
  ) values (
    nullif(upper(trim(coalesce(p_order->>'reference_code', ''))), ''),
    p_order->>'customer_name',
    nullif(p_order->>'customer_email', ''),
    nullif(p_order->>'customer_phone', ''),
    (p_order->>'order_type')::public.order_type,
    coalesce(nullif(p_order->>'status', ''), 'pending')::public.order_status,
    coalesce(nullif(p_order->>'source', ''), 'website')::public.reservation_source,
    nullif(p_order->>'delivery_address', ''),
    nullif(p_order->>'delivery_postal_code', ''),
    nullif(p_order->>'delivery_city', ''),
    nullif(p_order->>'delivery_latitude', '')::numeric(9,6),
    nullif(p_order->>'delivery_longitude', '')::numeric(9,6),
    nullif(p_order->>'route_distance_km', '')::numeric(6,2),
    nullif(p_order->>'route_duration_car_minutes', '')::integer,
    nullif(p_order->>'route_duration_walk_minutes', '')::integer,
    nullif(p_order->>'route_provider', ''),
    coalesce(nullif(p_order->>'geocoding_status', ''), 'pending')::public.geocoding_status_type,
    coalesce(nullif(p_order->>'delivery_geocoding_status', ''), 'not_attempted'),
    coalesce((p_order->>'delivery_fee')::numeric(10,2), 0.00),
    coalesce(nullif(p_order->>'delivery_zone_action', ''), 'allow'),
    (p_order->>'items_subtotal')::numeric(10,2),
    coalesce((p_order->>'packaging_total')::numeric(10,2), 0.00),
    coalesce((p_order->>'other_charges_total')::numeric(10,2), 0.00),
    coalesce((p_order->>'discount_total')::numeric(10,2), 0.00),
    (p_order->>'total_amount')::numeric(10,2),
    coalesce(nullif(p_order->>'payment_status', ''), 'pending')::public.payment_status,
    (p_order->>'payment_method')::public.payment_method,
    coalesce(nullif(p_order->>'customer_language', ''), 'pl'),
    nullif(p_order->>'customer_notes', ''),
    nullif(p_order->>'admin_notes', ''),
    coalesce((p_order->>'manual_delivery_fee')::boolean, false),
    coalesce((p_order->>'send_customer_email')::boolean, true),
    nullif(p_order->>'estimated_time', '')::timestamptz,
    nullif(p_order->>'approved_at', '')::timestamptz,
    nullif(p_order->>'table_id', '')::uuid,
    nullif(p_order->>'table_session_id', '')::uuid,
    v_idem,
    nullif(p_order->>'created_by_admin_id', '')::uuid
  )
  returning * into v_order;

  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into public.order_items (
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
    ) values (
      v_order.id,
      nullif(v_item->>'menu_item_id', '')::uuid,
      v_item->>'item_name_pl',
      v_item->>'item_name_en',
      (v_item->>'unit_price')::numeric(10,2),
      (v_item->>'quantity')::integer,
      (v_item->>'line_total')::numeric(10,2),
      nullif(v_item->>'customer_notes', ''),
      array(select jsonb_array_elements_text(coalesce(v_item->'allergens_snapshot', '[]'::jsonb))),
      coalesce((v_item->>'spice_level_snapshot')::integer, 0)
    );
  end loop;

  if p_charges is not null and jsonb_typeof(p_charges) = 'array' then
    for v_charge in select * from jsonb_array_elements(p_charges) loop
      insert into public.order_charges (
        order_id,
        charge_type,
        label_pl,
        label_en,
        amount,
        quantity,
        total_amount
      ) values (
        v_order.id,
        (v_charge->>'charge_type')::public.charge_type,
        v_charge->>'label_pl',
        v_charge->>'label_en',
        (v_charge->>'amount')::numeric(10,2),
        coalesce((v_charge->>'quantity')::integer, 1),
        (v_charge->>'total_amount')::numeric(10,2)
      );
    end loop;
  end if;

  return query select v_order.id, v_order.token, v_order.reference_code;
end;
$$;

revoke all on function public.create_order_atomic(jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.create_order_atomic(jsonb, jsonb, jsonb) to service_role;

notify pgrst, 'reload schema';
