do $$
begin
  lock table public.delivery_fee_rules in share row exclusive mode;
  if (select count(*) from public.delivery_fee_rules where is_active) <> 4
    or not exists(select from public.delivery_fee_rules where is_active and min_distance_km=0 and max_distance_km=2 and fee_amount=5 and rule_action='allow')
    or not exists(select from public.delivery_fee_rules where is_active and min_distance_km=2 and max_distance_km=5 and fee_amount=10 and rule_action='allow')
    or not exists(select from public.delivery_fee_rules where is_active and min_distance_km=5 and max_distance_km in (20,25) and fee_amount=15 and rule_action='allow')
    or not exists(select from public.delivery_fee_rules where is_active and min_distance_km in (20,26) and max_distance_km is null and rule_action='contact_restaurant')
  then raise exception 'Unexpected delivery configuration. Review before changing rates.';
  end if;
  update public.delivery_fee_rules set max_distance_km=20, updated_at=now()
    where is_active and min_distance_km=5;
  update public.delivery_fee_rules set min_distance_km=20, fee_amount=0, updated_at=now(),
    message_pl='Od 20 km prosimy o kontakt z restauracj' || chr(261),
    message_en='For delivery from 20 km please contact the restaurant'
    where is_active and max_distance_km is null;
end $$;
