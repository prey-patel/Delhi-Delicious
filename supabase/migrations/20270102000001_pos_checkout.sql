alter table public.team_roles drop constraint team_roles_permissions_check,
 add constraint team_roles_permissions_check check(permissions <@ array['orders','kitchen','tables','reservations','dispatch','drive','reports','menu','messages','settings','team','health','pos','pos_table']);
update public.team_roles set permissions=array_append(permissions,'pos'),updated_at=now() where id='manager' and 'orders'=any(permissions);
update public.team_roles set permissions=array_append(permissions,'pos_table'),updated_at=now() where id='waiter' and 'tables'=any(permissions);
create or replace function public.team_access(p_ids uuid[]) returns table(user_id uuid,base_role text,permissions text[])
language sql stable security definer set search_path='' as $$
 select p.id,p.role::text,case when p.role='owner' then array['owner','orders','kitchen','tables','reservations','dispatch','drive','reports','menu','messages','settings','team','health','pos','pos_table']
 else array(select distinct unnest(r.permissions) from public.team_roles r where r.id=p.role::text or exists
 (select from public.team_grants g where g.user_id=p.id and g.role_id=r.id and (g.expires_at is null or g.expires_at>now()))) end
 from public.profiles p where p.is_active and p.id=any(p_ids)
$$;

alter table public.orders add column pos_cash numeric(10,2), add column pos_card numeric(10,2),
 add constraint pos_balance check (
 (pos_cash is null and pos_card is null ) or
 (pos_cash is not null and pos_card is not null and pos_cash>=0 and pos_card>=0 and
  pos_cash+pos_card=total_amount and payment_status='paid' and
  ((payment_method::text='split_cash_card' and pos_cash>0 and pos_card>0) or
   (payment_method::text like 'cash_%' and pos_card=0) or
   (payment_method::text like 'card_%' and pos_cash=0))));

create function public.pos_submit(p_order jsonb,p_items jsonb,p_expected uuid,p_cash integer,p_card integer)
returns table(id uuid,reference_code text,replayed boolean)
language plpgsql security invoker set search_path='' as $$
declare
 actor uuid := (p_order->>'created_by_admin_id')::uuid;
 ticket text := p_order->>'idempotency_key';
 tab uuid := (p_order->>'table_id')::uuid;
 visit uuid;
 saved record;
begin
 if ticket is null or actor is null or ticket not like 'pos:'||actor::text||':%' then raise exception 'Missing ticket'; end if;
 perform pg_advisory_xact_lock(hashtextextended(ticket,0));
 if not exists(select from public.team_access(array[actor]) where
    ('pos'=any(permissions) or (p_order->>'order_type'='dine_in' and 'pos_table'=any(permissions))))
 then raise exception 'Permission denied'; end if;
 select o.id,o.reference_code,o.created_by_admin_id into saved from public.orders o where o.idempotency_key=ticket;
 if found then
   if saved.created_by_admin_id is distinct from actor then raise exception 'Ticket conflict'; end if;
   return query select saved.id,saved.reference_code,true;
   return;
 end if;
 if p_order->>'order_type'='dine_in' then
   perform 1 from public.dining_tables t where t.id=tab and t.is_active for update;
   if not found then raise exception 'TABLE_CHANGED'; end if;
   select s.id into visit from public.table_sessions s where s.table_id=tab and s.status='active' for update;
   if visit is distinct from p_expected then raise exception 'TABLE_CHANGED'; end if;
   if visit is null then
     insert into public.table_sessions(table_id,customer_name) values(tab,p_order->>'customer_name') returning table_sessions.id into visit;
   end if;
   p_order:=p_order||jsonb_build_object('table_session_id',visit);
 end if;
 if (p_order->>'payment_status'='paid') is distinct from (p_cash is not null and p_card is not null)
   or (p_cash is null)<>(p_card is null) then raise exception 'Invalid tender'; end if;
 select * into strict saved from public.create_order_atomic(p_order,p_items);
 if p_cash is not null then
   update public.orders o set pos_cash=p_cash/100.0,pos_card=p_card/100.0 where o.id=saved.id;
 end if;
 insert into public.team_audit(actor,event,subject,details) values(actor,'pos.submit',saved.reference_code,jsonb_build_object('cash',p_cash,'card',p_card));
 return query select saved.id,saved.reference_code,false;
end $$;
revoke all on function public.pos_submit(jsonb,jsonb,uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.pos_submit(jsonb,jsonb,uuid,integer,integer) to service_role;

CREATE OR REPLACE FUNCTION public.dd_sales_summary_v1(p_start timestamp with time zone, p_end timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with sales as (
  select pos_cash,pos_card,status='completed' as completed, coalesce(payment_status::text='paid',false) as paid,
    status not in ('cancelled','rejected') as valid, order_type::text as kind,
    round(total_amount::numeric,2) as amount, delivery_distance_car_meters as meters,
    case when lower(trim(payment_method::text)) like '%card%' then 'card'
         when lower(trim(payment_method::text)) in ('online','online_payment','blik','przelewy24','p24','stripe','payu') then 'online'
         else 'cash' end as channel
  from public.orders where created_at >= p_start and created_at < p_end
)
select jsonb_build_object(
  'grossSales',coalesce(sum(amount) filter(where completed),0),
  'totalSales',coalesce(sum(amount) filter(where completed and paid),0),
  'paidRevenue',coalesce(sum(amount) filter(where completed and paid),0),
  'unpaidRevenue',coalesce(sum(amount) filter(where completed and not paid),0),
  'totalOrders',count(*),
  'avgOrderValue',coalesce(round(avg(amount) filter(where completed and paid),2),0),
  'deliveryCount',count(*) filter(where valid and kind='delivery'),
  'takeawayCount',count(*) filter(where valid and kind='takeaway'),
  'dineInCount',count(*) filter(where valid and kind='dine_in'),
  'cancelledRejectedCount',count(*) filter(where not valid),
  'cashTotal',coalesce(sum(coalesce(pos_cash,case when channel='cash' then amount else 0 end)) filter(where completed and paid),0),
  'cardTotal',coalesce(sum(coalesce(pos_card,case when channel='card' then amount else 0 end)) filter(where completed and paid),0),
  'onlineTotal',coalesce(sum(amount) filter(where completed and paid and channel='online'),0),
  'avgDeliveryDistanceKm',coalesce(avg(meters) filter(where valid and kind='delivery' and meters>0)/1000,0)
) from sales
$function$;

create function public.pos_customer(p_phone text)
returns table(customer_name text,delivery_address text,delivery_city text,delivery_postal_code text)
language sql stable security invoker set search_path='' as $$
 select customer_name,delivery_address,delivery_city,delivery_postal_code from public.orders
 where p_phone ~ '^[0-9]{9,15}$' and
 regexp_replace(regexp_replace(customer_phone,'[^0-9]','','g'),'^48([0-9]{9})$','\1')=p_phone
 and status not in ('rejected','cancelled') order by created_at desc limit 1
$$;
revoke all on function public.pos_customer(text) from public,anon,authenticated;
grant execute on function public.pos_customer(text) to service_role;
