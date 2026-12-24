-- Handover page: one employee gives a tablet to another. No login; the secret in the link allows adding entries, never reading them.
create table public.handovers (
  id uuid primary key default gen_random_uuid(),
  no bigint generated always as identity,
  device_id uuid references public.devices(id) on delete set null,
  tablet text not null check (length(tablet) between 1 and 60),
  from_name text not null check (length(from_name) between 2 and 80), from_code text not null default '' check (length(from_code) <= 40), from_phone text not null default '' check (from_phone ~ '^[+0-9 -]{0,20}$'),
  to_name text not null check (length(to_name) between 2 and 80), to_code text not null default '' check (length(to_code) <= 40), to_phone text not null default '' check (to_phone ~ '^[+0-9 -]{0,20}$'),
  condition text not null check (condition in ('good','marks','damaged')),
  accessories text[] not null default '{}' check (accessories <@ '{charger,cable,cover,pen}'::text[]),
  battery int check (battery between 0 and 100),
  remarks text not null default '' check (length(remarks) <= 500),
  photos text[] not null default '{}',
  status text not null default 'open' check (status in ('open','done')),
  created_at timestamptz not null default now()
);
create index on public.handovers (created_at desc);
create table public.handover_tickets (handover_id uuid primary key references public.handovers(id) on delete cascade, hash text not null);
create table public.handover_config (id boolean primary key default true check (id), key text not null);
insert into public.handover_config (key) values (encode(extensions.gen_random_bytes(12),'hex'));
alter table public.handovers enable row level security;
alter table public.handover_tickets enable row level security;
alter table public.handover_config enable row level security;
revoke all on public.handovers, public.handover_tickets, public.handover_config from public, anon, authenticated;
grant select, delete on public.handovers to authenticated;
create policy view on public.handovers for select to authenticated using ((select public.can_view()));
create policy del on public.handovers for delete to authenticated using ((select public.can_manage()));

create function public.get_handover_key(p_new boolean default false) returns text language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role();
  if p_new then
    update public.handover_config set key = encode(extensions.gen_random_bytes(12),'hex');
    perform public.write_audit('handover.new_link', null, '{}');
  end if;
  return (select key from public.handover_config);
end $$;
create function public.check_handover_key(p_key text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.handover_config where public.sha(key) = public.sha(coalesce(p_key,''))) then raise exception 'bad_link'; end if;
end $$;
create function public.handover_tablets(p_key text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.check_handover_key(p_key);
  return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name),'[]') from public.devices where enrollment_state <> 'revoked');
end $$;
create function public.start_handover(p_key text, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare h uuid; t text := encode(extensions.gen_random_bytes(16),'hex'); d public.devices;
begin
  perform public.check_handover_key(p_key);
  if (select count(*) from public.handovers where created_at > now() - interval '1 hour') >= 200 then raise exception 'too_many'; end if;
  select * into d from public.devices where id = (p->>'device_id')::uuid and enrollment_state <> 'revoked';
  if d.id is null then raise exception 'device_not_found'; end if;
  insert into public.handovers (device_id,tablet,from_name,from_code,from_phone,to_name,to_code,to_phone,condition,accessories,battery,remarks)
  values (d.id, d.name, trim(p->>'from_name'), trim(coalesce(p->>'from_code','')), trim(coalesce(p->>'from_phone','')), trim(p->>'to_name'), trim(coalesce(p->>'to_code','')), trim(coalesce(p->>'to_phone','')),
    p->>'condition', array(select distinct jsonb_array_elements_text(coalesce(p->'accessories','[]'))), (p->>'battery')::int, trim(coalesce(p->>'remarks','')))
  returning id into h;
  insert into public.handover_tickets values (h, public.sha(t));
  return jsonb_build_object('id', h, 'ticket', t);
end $$;
-- A photo may only go into its own open entry: <entry>/<ticket>/<1 to 6>.jpg, within one hour
create function public.handover_upload_ok(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select p_name ~ '^[0-9a-f-]{36}/[0-9a-f]{32}/[1-6]\.jpg$' and exists (
    select 1 from public.handovers h join public.handover_tickets t on t.handover_id = h.id
    where h.id::text = split_part(p_name,'/',1) and h.status = 'open' and h.created_at > now() - interval '1 hour' and t.hash = public.sha(split_part(p_name,'/',2))) $$;
create function public.finish_handover(p_id uuid, p_ticket text) returns bigint language plpgsql security definer set search_path = '' as $$
declare f text[]; n bigint;
begin
  if not exists (select 1 from public.handovers h join public.handover_tickets t on t.handover_id = h.id where h.id = p_id and h.status = 'open' and t.hash = public.sha(p_ticket)) then raise exception 'bad_link'; end if;
  select array_agg(name order by name) into f from storage.objects where bucket_id = 'handovers' and name like p_id::text || '/' || p_ticket || '/%';
  if coalesce(array_length(f,1),0) < 2 then raise exception 'photos_missing'; end if;
  update public.handovers set status = 'done', photos = f where id = p_id returning no into n;
  delete from public.handover_tickets where handover_id = p_id;
  perform public.write_audit('handover.added', (select device_id from public.handovers where id = p_id), (select jsonb_build_object('no',no,'from',from_name,'to',to_name) from public.handovers where id = p_id), 'handover page');
  return n;
end $$;
revoke all on function public.get_handover_key(boolean), public.check_handover_key(text), public.handover_tablets(text), public.start_handover(text,jsonb), public.handover_upload_ok(text), public.finish_handover(uuid,text) from public, anon, authenticated;
grant execute on function public.get_handover_key(boolean) to authenticated;
grant execute on function public.handover_tablets(text), public.start_handover(text,jsonb), public.handover_upload_ok(text), public.finish_handover(uuid,text) to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('handovers','handovers',false,3000000,'{image/jpeg}');
create policy "handover photos add" on storage.objects for insert to anon, authenticated with check (bucket_id = 'handovers' and public.handover_upload_ok(name));
create policy "handover photos view" on storage.objects for select to authenticated using (bucket_id = 'handovers' and (select public.can_view()));
create policy "handover photos delete" on storage.objects for delete to authenticated using (bucket_id = 'handovers' and (select public.can_manage()));
