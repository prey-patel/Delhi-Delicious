create or replace function public.dd_sales_summary_v1(p_start timestamptz, p_end timestamptz)
returns jsonb language sql stable security invoker set search_path = ''
as $report$
with sales as (
  select status='completed' as completed, coalesce(payment_status::text='paid',false) as paid,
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
  'cashTotal',coalesce(sum(amount) filter(where completed and paid and channel='cash'),0),
  'cardTotal',coalesce(sum(amount) filter(where completed and paid and channel='card'),0),
  'onlineTotal',coalesce(sum(amount) filter(where completed and paid and channel='online'),0),
  'avgDeliveryDistanceKm',coalesce(avg(meters) filter(where valid and kind='delivery' and meters>0)/1000,0)
) from sales
$report$;
revoke all on function public.dd_sales_summary_v1(timestamptz,timestamptz) from public, anon, authenticated;
grant execute on function public.dd_sales_summary_v1(timestamptz,timestamptz) to service_role;
