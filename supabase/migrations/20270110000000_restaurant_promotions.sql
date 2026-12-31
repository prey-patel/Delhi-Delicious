create table public.restaurant_promotions (
 id uuid primary key default gen_random_uuid(), revision int not null default 1,
 state text not null check(state in ('draft','published','paused','archived')),
 spec jsonb not null, editor uuid not null, updated_at timestamptz not null default now()
);
create unique index promo_codes on public.restaurant_promotions(upper(spec->>'code')) where state='published' and spec->>'code'<>'';
create table public.promotion_versions (
 promotion_id uuid references public.restaurant_promotions,revision int, state text, spec jsonb,editor uuid,changed_at timestamptz default now(),primary key(promotion_id,revision)
);
create table public.promotion_sales (
 order_id uuid primary key references public.orders on delete cascade,promotion_id uuid not null,revision int not null,
 day date not null,foreign key(promotion_id,revision) references public.promotion_versions
);
create index promotion_usage on public.promotion_sales(promotion_id,day);
create table public.promotion_views(promotion_id uuid references public.restaurant_promotions, day date, views bigint default 1,primary key(promotion_id,day));
alter table public.restaurant_promotions enable row level security;
alter table public.promotion_versions enable row level security;
alter table public.promotion_sales enable row level security;
alter table public.promotion_views enable row level security;
revoke all on public.restaurant_promotions,public.promotion_versions,public.promotion_sales,public.promotion_views from public,anon,authenticated;
grant select,insert,update on public.restaurant_promotions,public.promotion_views to service_role;
grant select,insert on public.promotion_sales,public.promotion_versions to service_role;
create function public.promotion_audit() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' then new.revision:=old.revision+1;new.updated_at:=clock_timestamp();end if;
 return new;
end $$;
create trigger promotion_revision before update on public.restaurant_promotions for each row execute function public.promotion_audit();
create function public.promotion_record() returns trigger language plpgsql set search_path='' as $$
begin
 insert into public.promotion_versions(promotion_id,revision,state,spec,editor) values(new.id,new.revision,new.state,new.spec,new.editor);
 return new;
end $$;
create trigger promotion_history after insert or update on public.restaurant_promotions for each row execute function public.promotion_record();
create function public.promotion_active(s jsonb,t timestamp) returns boolean language sql immutable set search_path='' as $$
 select t::date between (s->>'start')::date and (s->>'end')::date
 and (s->'dates' ? t::date::text or (jsonb_array_length(s->'dates')=0 and s->'days' ? extract(isodow from t)::int::text))
 and t::time >= (s->>'from')::time and t::time < (s->>'until')::time
$$;
create function public.promotion_phone(v text) returns text language sql immutable set search_path='' as $$
 select nullif(regexp_replace(regexp_replace(coalesce(v,''),'[^0-9]','','g'),'^(0048|48)([0-9]{9})$','\2'),'')
$$;
create function public.available_promotions() returns setof public.restaurant_promotions language sql stable set search_path='' as $$
 select p.* from public.restaurant_promotions p
 where p.state='published' and public.promotion_active(p.spec,now() at time zone 'Europe/Warsaw')
 and not exists(select 1 from jsonb_array_elements_text(p.spec->'dishes') d where not exists(
 select from public.menu_items m where m.id=d::uuid and m.is_available and m.is_active and not m.is_deleted))
 and (p.spec->>'gift'='' or exists(select from public.menu_items m where m.id=nullif(p.spec->>'gift','')::uuid and m.is_available and m.is_active and not m.is_deleted))
 and (jsonb_array_length(p.spec->'categories')=0 or exists(select from public.menu_items m where p.spec->'categories' ? m.category_id::text and m.is_available and m.is_active and not m.is_deleted))
 and not exists(select 1 from public.promotion_sales r join public.orders o on o.id=r.order_id
 where r.promotion_id=p.id and o.status::text not in ('cancelled','rejected') group by r.promotion_id
 having count(*)>=nullif((p.spec->>'limit')::int,0) or count(*) filter(where r.day=(now() at time zone 'Europe/Warsaw')::date)>=nullif((p.spec->>'daily')::int,0))
 order by (p.spec->>'priority')::int desc,p.id
$$;
create function public.promotion_quote(lines jsonb,channel text,phone text,code text,fee int) returns jsonb language plpgsql set search_path='' as $$
declare p record;s jsonb;basket jsonb;subtotal int;eligible int;qty int;giftprice int;discount int;
 best int:=0;winner jsonb:='{"discount":0}';customer text:=public.promotion_phone(phone);
begin
 if not exists(select from public.restaurant_promotions where state='published') then return winner;end if;
 select jsonb_agg(jsonb_build_object('id',m.id,'cat',m.category_id,'price',round(m.price*100),'n',b.n)),round(sum(m.price*100*b.n))
 into basket,subtotal from (select (x->>'menu_item_id')::uuid id,sum((x->>'quantity')::int) n from jsonb_array_elements(lines)x group by 1)b
 join public.menu_items m on m.id=b.id and m.is_available and m.is_active and not m.is_deleted;
 if basket is null then return winner;end if;
 for p in select * from public.available_promotions() loop
  s:=p.spec;
  if not (s->'channels' ? channel) or s->>'kind'='feature' or subtotal<(s->>'minimum')::int
    or upper(s->>'code')<>upper(trim(coalesce(code,''))) then continue;end if;
  if (s->>'first')::boolean or (s->>'perPerson')::int>0 then
    if customer is null or length(customer)<9 then continue;end if;
    if (s->>'first')::boolean and exists(select from public.orders o where public.promotion_phone(o.customer_phone)=customer and o.status::text not in ('cancelled','rejected')) then continue;end if;
    if (s->>'perPerson')::int>0 and (select count(*) from public.promotion_sales r join public.orders o on o.id=r.order_id where r.promotion_id=p.id and public.promotion_phone(o.customer_phone)=customer and o.status::text not in ('cancelled','rejected')) >= (s->>'perPerson')::int then continue;end if;
  end if;
  select sum((i->>'price')::int*(i->>'n')::int),sum((i->>'n')::int) into eligible,qty from jsonb_array_elements(basket)i
   where (s->'dishes' ? (i->>'id') or s->'categories' ? (i->>'cat') or (s->'categories'='[]' and s->'dishes'='[]'));
  if coalesce(eligible,0)<=0 then continue;end if;
  case s->>'kind'
   when 'percent' then discount:=round(eligible::numeric*(s->>'value')::int/100);
   when 'fixed' then discount:=least(eligible,(s->>'value')::int);
   when 'delivery' then discount:=case when channel in ('delivery','pos_delivery') then fee else 0 end;
   when 'price' then select sum(greatest(0,(i->>'price')::int-(s->>'value')::int)*(i->>'n')::int) into discount from jsonb_array_elements(basket)i where s->'dishes' ? (i->>'id');
   when 'combo' then
     select count(*),sum((i->>'price')::int) into qty,discount from jsonb_array_elements(basket)i where s->'dishes' ? (i->>'id');
     if qty<>jsonb_array_length(s->'dishes') then continue;end if;
     discount:=discount-(s->>'value')::int;
   when 'gift' then
     select (i->>'price')::int into giftprice from jsonb_array_elements(basket)i where i->>'id'=s->>'gift';
     if giftprice is null or qty-(case when s->'dishes' ? (s->>'gift') then 1 else 0 end) < (s->>'buy')::int then continue;end if;
     discount:=giftprice;
   else continue;
  end case;
  if (s->>'cap')::int>0 then discount:=least(discount,(s->>'cap')::int);end if;
  if discount>best then
    best:=discount;winner:=jsonb_build_object('id',p.id,'revision',p.revision,'discount',discount,'en',s->>'en','pl',s->>'pl');
  end if;
 end loop;
 return winner;
end $$;

create function public.promotion_checkout(p_order jsonb,p_items jsonb,p_code text,p_promo uuid,p_pos boolean default false,p_expected uuid default null,p_cash int default null,p_card int default null)
 returns table(id uuid,token uuid,reference_code text,replayed boolean)
 language plpgsql set search_path='' as $$
declare q jsonb; saved record; channel text:=p_order->>'order_type';ticket text:=nullif(p_order->>'idempotency_key','');
 gross numeric:=(p_order->>'items_subtotal')::numeric+coalesce((p_order->>'packaging_total')::numeric,0)+coalesce((p_order->>'delivery_fee')::numeric,0);
begin
 if p_promo is null or not (p_order ? 'discount_total') or (p_order->>'discount_total')::numeric<=0 then raise exception 'PROMO_CHANGED';end if;
 if ticket is not null then
  perform pg_advisory_xact_lock(hashtextextended(ticket,0));
  select o.* into saved from public.orders o where o.idempotency_key=ticket;
  if found then
   if saved.created_by_admin_id is distinct from (p_order->>'created_by_admin_id')::uuid or saved.total_amount is distinct from (p_order->>'total_amount')::numeric or saved.customer_phone is distinct from nullif(p_order->>'customer_phone','') and coalesce(saved.customer_phone,'')<>coalesce(p_order->>'customer_phone','') then raise exception 'Ticket conflict';end if;
   return query select saved.id,saved.token,saved.reference_code,true;return;
  end if;
 end if;
 perform 1 from public.restaurant_promotions where restaurant_promotions.id=p_promo for update;
 if not found then raise exception 'PROMO_CHANGED';end if;
 if nullif(p_order->>'customer_phone','') is not null then perform pg_advisory_xact_lock(hashtextextended(public.promotion_phone(p_order->>'customer_phone'),1));end if;
 if exists(select from jsonb_array_elements(p_items) i left join public.menu_items m on m.id=(i->>'menu_item_id')::uuid where m.id is null or m.is_active is not true or m.is_available is not true or m.is_deleted or m.price is distinct from (i->>'unit_price')::numeric) then raise exception 'PROMO_CHANGED';end if;
 if p_pos then channel:='pos_'||channel;elsif channel='dine_in' then channel:='qr';end if;
 q:=public.promotion_quote(p_items,channel,p_order->>'customer_phone',p_code,round(coalesce((p_order->>'delivery_fee')::numeric,0)*100)::int);
 if (q->>'id')::uuid is distinct from p_promo or (q->>'discount')::int is distinct from (p_order->>'discount_total')::numeric*100
 or gross-(p_order->>'discount_total')::numeric is distinct from (p_order->>'total_amount')::numeric or gross<(p_order->>'discount_total')::numeric then raise exception 'PROMO_CHANGED';end if;
 if p_pos then
  select * into strict saved from public.pos_submit(p_order,p_items,p_expected,p_cash,p_card);
 else
  select * into strict saved from public.create_order_atomic(p_order,p_items);
 end if;
 insert into public.promotion_sales(order_id,promotion_id,revision,day) values(saved.id,p_promo,(q->>'revision')::int,(now() at time zone 'Europe/Warsaw')::date);
 return query select o.id,o.token,o.reference_code,false from public.orders o where o.id=saved.id;
end $$;
create function public.promotion_impression(campaign uuid) returns void language sql set search_path='' as $$
 insert into public.promotion_views(promotion_id,day) select p.id,(now() at time zone 'Europe/Warsaw')::date from public.available_promotions() p where p.id=campaign
 on conflict(promotion_id,day) do update set views=public.promotion_views.views+1
$$;
create function public.promotion_metrics() returns table(campaign uuid,orders_count bigint,sales numeric,savings numeric,views bigint) language sql set search_path='' as $$
 select p.id,count(o.id),coalesce(sum(o.total_amount),0),coalesce(sum(o.discount_total),0),
 coalesce((select sum(v.views)::bigint from public.promotion_views v where v.promotion_id=p.id),0)
 from public.restaurant_promotions p left join public.promotion_sales r on r.promotion_id=p.id
 left join public.orders o on o.id=r.order_id and o.status::text not in ('rejected','cancelled') group by p.id
$$;
revoke execute on function public.promotion_audit() from public,anon,authenticated;
grant execute on function public.promotion_audit() to service_role;
revoke execute on function public.promotion_record() from public,anon,authenticated;
grant execute on function public.promotion_record() to service_role;
revoke execute on function public.promotion_active(jsonb,timestamp) from public,anon,authenticated;
grant execute on function public.promotion_active(jsonb,timestamp) to service_role;
revoke execute on function public.promotion_phone(text) from public,anon,authenticated;
grant execute on function public.promotion_phone(text) to service_role;
revoke execute on function public.available_promotions() from public,anon,authenticated;
grant execute on function public.available_promotions() to service_role;
revoke execute on function public.promotion_quote(jsonb,text,text,text,int) from public,anon,authenticated;
grant execute on function public.promotion_quote(jsonb,text,text,text,int) to service_role;
revoke execute on function public.promotion_checkout(jsonb,jsonb,text,uuid,boolean,uuid,int,int) from public,anon,authenticated;
grant execute on function public.promotion_checkout(jsonb,jsonb,text,uuid,boolean,uuid,int,int) to service_role;
revoke execute on function public.promotion_impression(uuid) from public,anon,authenticated;
grant execute on function public.promotion_impression(uuid) to service_role;
revoke execute on function public.promotion_metrics() from public,anon,authenticated;
grant execute on function public.promotion_metrics() to service_role;