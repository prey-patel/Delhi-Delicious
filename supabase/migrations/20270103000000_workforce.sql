-- Service-only records. Optimistic branch revision serializes validation across server instances.
create table public.workforce_sites (
 id uuid primary key default gen_random_uuid(), label text not null, revision bigint not null default 0,
 next_run timestamptz, enabled boolean not null default false
);
insert into public.workforce_sites(label) values ('Delhi Delicious · Ząbki');
create table public.workforce_records (
 site uuid references public.workforce_sites not null, id uuid not null, kind text not null,
 employee uuid references public.profiles, payload jsonb not null, updated_at timestamptz not null default now(),
 primary key(site,id)
);
create index workforce_person on public.workforce_records(employee,kind);
create table public.workforce_audit (
 site uuid references public.workforce_sites not null, revision bigint not null, actor uuid not null references public.profiles,
 operation text not null, changes jsonb not null, created_at timestamptz not null default now(), primary key(site,revision)
);
create index workforce_actor on public.workforce_audit(actor);
create table public.workforce_notices (
 site uuid references public.workforce_sites not null, key text not null, recipient uuid references public.profiles not null,
 created_at timestamptz default now(), delivered boolean not null default false, primary key(site,key,recipient)
);
create index workforce_recipient on public.workforce_notices(recipient);
alter table public.workforce_sites enable row level security;
alter table public.workforce_records enable row level security;
alter table public.workforce_audit enable row level security;
alter table public.workforce_notices enable row level security;
revoke all on public.workforce_sites,public.workforce_records,public.workforce_audit,public.workforce_notices from public,anon,authenticated,service_role;
grant select,update on public.workforce_sites to service_role;
grant select,insert,update on public.workforce_records,public.workforce_notices to service_role;
grant select,insert on public.workforce_audit to service_role;
create function public.workforce_commit(p_site uuid,p_revision bigint,p_actor uuid,p_role text,p_action text,p_rows jsonb)
returns bigint language plpgsql security invoker set search_path='' as $$
declare r jsonb; rev bigint; diff jsonb:='[]'; old_val jsonb;
begin
 perform 1 from public.profiles where id=p_actor and is_active and role::text=p_role for share;
 if not found then raise exception 'inactive'; end if;
 update public.workforce_sites set revision=revision+1 where id=p_site and revision=p_revision returning revision into rev;
 if not found then raise exception 'conflict'; end if;
 for r in select * from jsonb_array_elements(p_rows) loop
   if r->>'employee' is not null then
     perform 1 from public.profiles where id=(r->>'employee')::uuid and is_active for share;
     if not found and p_action not in ('review','close','reopen','cancel') then raise exception 'inactive'; end if;
   end if;
   select payload into old_val from public.workforce_records where site=p_site and id=(r->>'id')::uuid;
   if old_val is not null and r->>'kind'<>old_val->>'kind' then raise exception 'kind'; end if;
   insert into public.workforce_records(site,id,kind,employee,payload)
   values(p_site,(r->>'id')::uuid,r->>'kind',(r->>'employee')::uuid,r)
   on conflict(site,id) do update set employee=excluded.employee,payload=excluded.payload,updated_at=now();
   diff:=diff||jsonb_build_array(jsonb_build_object('before',old_val-array['hash','secret','pin'],'after',r-array['hash','secret','pin']));
   if r->>'kind'='policy' then
     update public.workforce_sites set enabled=(r->>'enabled')::boolean where id=p_site;
   end if;
 end loop;
 insert into public.workforce_audit(site,revision,actor,operation,changes) values(p_site,rev,p_actor,p_action,diff);
 return rev;
end $$;
revoke all on function public.workforce_commit(uuid,bigint,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.workforce_commit(uuid,bigint,uuid,text,text,jsonb) to service_role;
