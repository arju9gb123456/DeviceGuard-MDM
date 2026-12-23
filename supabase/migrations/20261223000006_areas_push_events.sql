-- Areas with exit alerts, phone notifications (ntfy.sh), tablet activity log, Wi-Fi kept on, message read receipts
create extension if not exists pg_net;

alter table public.device_policies add column keep_wifi_on boolean not null default false;
grant insert (keep_wifi_on), update (keep_wifi_on) on public.device_policies to authenticated;
alter table public.settings add column google_maps_key text check (google_maps_key ~ '^[A-Za-z0-9_-]{20,80}$');
grant update (google_maps_key) on public.settings to authenticated;

create table public.zones (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  radius_m int not null check (radius_m between 100 and 50000),
  created_at timestamptz not null default now()
);
alter table public.devices add column zone_id uuid references public.zones(id) on delete set null;
grant insert (zone_id), update (zone_id) on public.devices to authenticated;
create table public.device_events (
  id bigint generated always as identity primary key,
  device_id uuid not null references public.devices(id) on delete cascade,
  type text not null, detail text not null default '', at timestamptz not null,
  unique (device_id, at, type, detail)
);
create index on public.device_events (at);
create table public.push_config (
  id boolean primary key default true check (id), topic text not null,
  types text[] not null default '{left_area,offline,location_off}'
);
alter table public.zones enable row level security;
alter table public.device_events enable row level security;
alter table public.push_config enable row level security;
revoke all on public.zones, public.device_events, public.push_config from anon, authenticated;
grant select on public.zones, public.device_events to authenticated;
grant insert (name,lat,lng,radius_m), update (name,lat,lng,radius_m), delete on public.zones to authenticated;
create policy view on public.zones for select to authenticated using ((select public.can_view()));
create policy ins on public.zones for insert to authenticated with check ((select public.can_manage()));
create policy upd on public.zones for update to authenticated using ((select public.can_manage())) with check ((select public.can_manage()));
create policy del on public.zones for delete to authenticated using ((select public.can_manage()));
create policy view on public.device_events for select to authenticated using ((select public.can_view()));
create trigger audit after insert or update or delete on public.zones for each row execute function public.audit_row();

-- Outside only when even the GPS error margin cannot explain it, so a weak signal does not ring the phone
create function public.check_zone(p_device uuid) returns void language plpgsql set search_path = '' as $$
declare r record; dist double precision;
begin
  select s.lat, s.lng, coalesce(s.accuracy,0) acc, z.name, z.lat zlat, z.lng zlng, z.radius_m into r
    from public.devices d join public.device_status s on s.device_id=d.id left join public.zones z on z.id=d.zone_id
    where d.id=p_device and d.enrollment_state='active';
  if r.zlat is null or r.lat is null then perform public.resolve_alert(p_device,'left_area'); return; end if;
  dist := 12742000 * asin(least(1, sqrt(power(sin(radians(r.lat-r.zlat)/2),2) + cos(radians(r.lat))*cos(radians(r.zlat))*power(sin(radians(r.lng-r.zlng)/2),2))));
  if dist - r.acc > r.radius_m then perform public.raise_alert(p_device,'left_area','Left "'||r.name||'", about '||case when dist<1000 then round(dist)||' m' else round((dist/1000)::numeric,1)||' km' end||' from its centre');
  elsif dist <= r.radius_m then perform public.resolve_alert(p_device,'left_area'); end if;
end $$;
create function public.on_zone_input() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name='device_status' then perform public.check_zone(new.device_id);
  elsif tg_table_name='devices' then perform public.check_zone(new.id);
  else perform public.check_zone(id) from public.devices where zone_id=new.id; end if;
  return null;
end $$;
create trigger zone_check after update of lat, lng on public.device_status for each row execute function public.on_zone_input();
create trigger zone_check after update of zone_id on public.devices for each row execute function public.on_zone_input();
create trigger zone_check after update on public.zones for each row execute function public.on_zone_input();

-- Phone notifications: only the tablet name and the problem are sent, never coordinates
create function public.push(p_title text, p_message text) returns void language plpgsql set search_path = '' as $$
declare t text;
begin
  select topic into t from public.push_config;
  if t is null then return; end if;
  perform net.http_post(url := 'https://ntfy.sh/', body := jsonb_build_object('topic',t,'title',p_title,'message',p_message,'priority',5,'tags',jsonb_build_array('rotating_light')));
exception when others then raise warning 'push failed: %', sqlerrm; -- a failed notification must not break the tablet's sync
end $$;
create function public.on_alert() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.push_config where new.type = any(types)) then
    perform public.push('DeviceGuard: '||(select name from public.devices where id=new.device_id), new.message);
  end if;
  return null;
end $$;
create trigger push after insert on public.alerts for each row execute function public.on_alert();
create function public.get_push(p_new_topic boolean default false) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t text := 'deviceguard-'||encode(extensions.gen_random_bytes(12),'hex');
begin
  perform public.require_role(true);
  if p_new_topic then
    insert into public.push_config(topic) values (t) on conflict (id) do update set topic=excluded.topic;
    perform public.write_audit('push.new_topic', null, '{}');
  end if;
  return (select jsonb_build_object('topic',topic,'types',types) from public.push_config);
end $$;
create function public.set_push_types(p_types text[]) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role(true);
  if not p_types <@ '{left_area,offline,location_off,low_battery,policy_failed}'::text[] then raise exception 'bad_type'; end if;
  update public.push_config set types=p_types;
end $$;
create function public.test_push() returns void language plpgsql security definer set search_path = '' as $$
begin perform public.require_role(true); perform public.push('DeviceGuard test','Phone alerts are working.'); end $$;

create function public.save_events(p_device uuid, p_events jsonb) returns void language sql set search_path = '' as $$
  insert into public.device_events (device_id,type,detail,at)
  select p_device, left(e->>'t',30), left(coalesce(e->>'d',''),200), (e->>'at')::timestamptz
  from (select e from jsonb_array_elements(case when jsonb_typeof(p_events)='array' then p_events else '[]' end) e limit 200) x
  where e->>'t' ~ '^[a-z_]+$' and (e->>'at')::timestamptz between now()-interval '30 days' and now()+interval '5 minutes'
  on conflict do nothing $$;
-- A tablet with an area reports at least every 5 minutes, otherwise the exit alert would come too late
create function public.device_settings(p_device uuid) returns jsonb language sql stable set search_path = '' as $$
  select (to_jsonb(s) - 'google_maps_key') || jsonb_build_object('report_minutes', case when d.zone_id is null then s.report_minutes else least(s.report_minutes,5) end)
  from public.settings s, public.devices d where d.id=p_device $$;

do $$ declare f text; a text[]; begin
  f := pg_get_functiondef('public.device_sync(uuid,text,jsonb,jsonb,jsonb,jsonb)'::regprocedure);
  foreach a slice 1 in array array[
    ['to_jsonb(st)', 'public.device_settings(p_device)'],
    ['perform public.resolve_alert(p_device,''offline'');', 'perform public.save_events(p_device, p_status->''events''); perform public.resolve_alert(p_device,''offline'');'],
    ['and status in (''pending'',''delivered'',''expired'') returning', 'and (status in (''pending'',''delivered'',''expired'') or (type=''message'' and r->>''message''=''Read'')) returning']] loop
    if position(a[1] in f)=0 then raise exception 'device_sync changed: %', a[1]; end if;
    f := replace(f, a[1], a[2]);
  end loop;
  execute f;
  f := pg_get_functiondef('public.run_maintenance()'::regprocedure);
  if position('delete from public.audit_logs' in f)=0 then raise exception 'run_maintenance changed'; end if;
  execute replace(f, 'delete from public.audit_logs', 'delete from public.device_events where at < now()-make_interval(days=>st.retention_days); delete from public.audit_logs');
end $$;

create or replace view public.device_overview with (security_invoker = true) as
select d.id, d.name, d.asset_tag, d.serial, d.notes, d.manufacturer, d.model, d.android_version,
  d.employee_id, e.name employee_name, e.code employee_code, e.department,
  coalesce(d.policy_id, dp.id) policy_id, d.policy_id is null uses_default_policy,
  p.name policy_name, p.version + d.block_rev policy_target_version,
  d.enrollment_state, d.enrolled_at, d.created_at,
  s.last_seen_at, s.battery, s.charging, s.network, s.free_storage_mb, s.app_version,
  coalesce(s.is_device_owner,false) is_device_owner, s.location_permission, s.location_enabled,
  s.policy_version, s.policy_state, s.policy_errors, se.name signed_in_name, s.signed_in_at,
  s.lat, s.lng, s.accuracy, s.location_at,
  coalesce(d.enrollment_state='active' and s.last_seen_at > now() - make_interval(mins => st.offline_minutes), false) online,
  (select count(*)::int from public.alerts a where a.device_id=d.id and a.resolved_at is null) open_alerts,
  d.blocked_apps, d.allowed_apps, d.zone_id
from public.devices d
cross join public.settings st
left join public.device_policies dp on dp.is_default
left join public.device_policies p on p.id = coalesce(d.policy_id, dp.id)
left join public.employees e on e.id = d.employee_id
left join public.device_status s on s.device_id = d.id
left join public.employees se on se.id = s.signed_in_employee;

revoke all on function public.check_zone(uuid), public.on_zone_input(), public.push(text,text), public.on_alert(), public.get_push(boolean), public.set_push_types(text[]),
  public.test_push(), public.save_events(uuid,jsonb), public.device_settings(uuid) from public, anon, authenticated;
grant execute on function public.get_push(boolean), public.set_push_types(text[]), public.test_push() to authenticated;
