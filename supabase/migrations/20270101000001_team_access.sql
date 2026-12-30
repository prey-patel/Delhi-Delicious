-- Apply after the enum migration commits. A custom-only account starts with no privileges.
create table public.team_roles(
 id text primary key, title text not null check(length(title) between 1 and 48),
 permissions text[] not null default '{}', updated_at timestamptz not null default now(),
 check(permissions <@ array['orders','kitchen','tables','reservations','dispatch','drive','reports','menu','messages','settings','team','health']),
 check(id not in ('owner','custom','staff'))
);
create unique index team_role_title on public.team_roles(lower(title));
insert into public.team_roles(id,title,permissions) values
 ('manager','Manager','{orders,kitchen,tables,reservations,dispatch,reports,menu,messages,settings,team,health}'),
 ('kitchen','Kitchen','{kitchen}'),('waiter','Waiter','{tables,reservations}'),('driver','Driver','{drive}');
create table public.team_grants(
 user_id uuid references public.profiles(id) on delete cascade,
 role_id text references public.team_roles(id) on delete cascade,
 expires_at timestamptz, primary key(user_id,role_id));
create index team_grant_role on public.team_grants(role_id);
create table public.team_audit(
 id bigint generated always as identity primary key, actor uuid, event text not null, subject text,
 details jsonb not null default '{}', occurred_at timestamptz not null default now());
alter table public.team_roles enable row level security;
alter table public.team_grants enable row level security;
alter table public.team_audit enable row level security;
revoke all on public.team_roles,public.team_grants,public.team_audit from public,anon,authenticated;
grant select,insert,update,delete on public.team_roles,public.team_grants to service_role;
grant select,insert on public.team_audit to service_role;
alter table public.orders add column assigned_driver_id uuid references public.profiles(id) on delete set null;
create index orders_driver_status on public.orders(assigned_driver_id,status) where assigned_driver_id is not null;
update public.profiles set role='waiter' where role='staff';
alter table public.profiles alter column role set default 'waiter';
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.profiles(id,email,role,full_name,phone,is_active) values
 (new.id,new.email,'waiter',coalesce(new.raw_user_meta_data->>'full_name','Team member'),new.raw_user_meta_data->>'phone',false);
 return new;
end $$;

create function public.team_access(p_ids uuid[]) returns table(user_id uuid,base_role text,permissions text[])
language sql stable security definer set search_path='' as $$
 select p.id,p.role::text,case when p.role='owner' then array['owner','orders','kitchen','tables','reservations','dispatch','drive','reports','menu','messages','settings','team','health']
 else array(select distinct unnest(r.permissions) from public.team_roles r where r.id=p.role::text or exists
 (select from public.team_grants g where g.user_id=p.id and g.role_id=r.id and (g.expires_at is null or g.expires_at>now()))) end
 from public.profiles p where p.is_active and p.id=any(p_ids)
$$;
revoke all on function public.team_access(uuid[]) from public,anon,authenticated;
grant execute on function public.team_access(uuid[]) to service_role;
create function private.team_can(cap text) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select cap=any(permissions) from public.team_access(array[auth.uid()])),false)
$$;
revoke all on function private.team_can(text) from public,anon;
grant execute on function private.team_can(text) to authenticated;

-- Keep private rows out of browser sessions without an explicit business purpose.
-- Kitchen and courier screens use narrow server projections. Client writes use guarded actions.
do $$
declare t text; perm text;
begin
 for t,perm in select * from (values
 ('orders','orders'),('order_items','orders'),('order_charges','orders'),('order_status_events','orders'),
 ('reservations','reservations'),('reservation_status_events','reservations'),('contact_inquiries','messages'),
 ('table_sessions','tables'),('table_service','tables'),('admin_activity_logs','owner'),('email_logs','owner'),
 ('notification_logs','owner'),('push_notification_logs','owner')) v(t,perm) loop
   execute format('create policy team_scope on public.%I as restrictive for select to authenticated using ((select private.team_can(%L)))',t,perm);
   execute format('create policy team_read on public.%I for select to authenticated using ((select private.team_can(%L)))',t,perm);
 end loop;
 foreach t in array array['orders','order_items','order_charges','order_status_events','reservations','reservation_status_events','profiles','table_sessions','table_service','contact_inquiries','categories','menu_items','menu_item_packaging_rules','dining_tables','delivery_fee_rules','delivery_postal_codes','delivery_zones','holiday_closures','media_assets','operational_status','packaging_fee_rules','service_hours','site_content','system_settings'] loop
   execute format('revoke insert,update,delete,truncate on public.%I from authenticated',t);
 end loop;
end $$;
create policy team_profile_read on public.profiles as restrictive for select to authenticated
 using (id=(select auth.uid()) or (select private.team_can('team')));

-- Serialise owner removals and protect the final active owner across concurrent requests.
create function private.team_profile_change() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.role='owner' and old.is_active and (tg_op='DELETE' or new.role<>'owner' or not new.is_active) then
   perform pg_advisory_xact_lock(782210);
   if not exists(select from public.profiles where id<>old.id and is_active and role='owner') then
     raise exception 'An active owner is required';
   end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 if new.role<>old.role or not new.is_active then
   delete from public.team_grants where user_id=old.id;
   update public.orders set assigned_driver_id=null where assigned_driver_id=old.id and status in ('ready_for_pickup','out_for_delivery');
 end if;
 return new;
end $$;
create trigger team_profile_guard before update of role,is_active or delete on public.profiles for each row execute function private.team_profile_change();

-- Configuration and its audit entry commit together. Only the authenticated owner can change grants.
create function public.team_change(p_kind text,p_id text,p_target uuid,p_title text,p_permissions text[],p_expiry timestamptz)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists (select from public.profiles where id=auth.uid() and is_active and role='owner' for share) then raise exception 'Owner required'; end if;
 if p_kind='create' then
   insert into public.team_roles(id,title,permissions) values(gen_random_uuid()::text,trim(p_title),p_permissions);
 elsif p_kind='edit' then
   update public.team_roles set permissions=p_permissions,updated_at=now() where id=p_id;
 elsif p_kind='remove' then
   delete from public.team_roles where id=p_id and id not in ('manager','waiter','kitchen','driver');
 elsif p_kind='grant' then
   if p_expiry<=now() then raise exception 'Expiry must be in the future'; end if;
   if not exists(select from public.profiles where id=p_target and is_active and role<>'owner' for update) then raise exception 'Invalid employee'; end if;
   insert into public.team_grants values(p_target,p_id,p_expiry)
   on conflict(user_id,role_id) do update set expires_at=excluded.expires_at;
 elsif p_kind='revoke' then
   delete from public.team_grants where user_id=p_target and role_id=p_id;
 else raise exception 'Invalid operation'; end if;
 if not found then raise exception 'Role or assignment unavailable'; end if;
 insert into public.team_audit(actor,event,subject,details) values(auth.uid(),p_kind,coalesce(p_target::text,p_id),jsonb_build_object('role',p_id,'title',p_title,'permissions',p_permissions,'expires',p_expiry));
end $$;
revoke all on function public.team_change(text,text,uuid,text,text[],timestamptz) from public,anon;
grant execute on function public.team_change(text,text,uuid,text,text[],timestamptz) to authenticated;
