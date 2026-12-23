-- Live tracking, lost mode, lock when a tablet leaves its area, repeated phone alerts
alter table public.devices add column live boolean not null default false, add column lost_since timestamptz, add column lost_message text, add column lost_phone text;
grant update (live) on public.devices to authenticated;
alter table public.zones add column lock_on_exit boolean not null default false;
grant insert (lock_on_exit), update (lock_on_exit) on public.zones to authenticated;
alter table public.settings add column contact_phone text check (contact_phone ~ '^[+0-9 -]{6,20}$');
grant update (contact_phone) on public.settings to authenticated;

create function public.set_lost(p_device uuid, p_on boolean, p_message text default null, p_phone text default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role();
  if p_on and coalesce(p_phone,'') !~ '^[+0-9 -]{6,20}$' then raise exception 'bad_phone'; end if;
  update public.devices set lost_since = case when p_on then now() end, lost_message = case when p_on then left(nullif(trim(p_message),''),300) end, lost_phone = case when p_on then p_phone end
    where id = p_device and enrollment_state = 'active';
  if not found then raise exception 'device_not_found'; end if;
end $$;

-- Live: switched on by the admin, or automatically while the tablet is lost or outside its area
create function public.is_live(p_device uuid) returns boolean language sql stable set search_path = '' as $$
  select d.live or d.lost_since is not null or exists (select 1 from public.alerts a where a.device_id = d.id and a.type = 'left_area' and a.resolved_at is null)
  from public.devices d where d.id = p_device $$;
-- A lost tablet is located at any hour; everything else keeps to the work-hours setting
create function public.location_allowed_for(p_device uuid, p_at timestamptz) returns boolean language sql stable set search_path = '' as $$
  select public.location_allowed(p_at) or exists (select 1 from public.devices where id = p_device and p_at >= lost_since) $$;
create or replace function public.device_settings(p_device uuid) returns jsonb language sql stable set search_path = '' as $$
  select (to_jsonb(s) - 'google_maps_key') || jsonb_build_object(
      'report_minutes', case when d.zone_id is null then s.report_minutes else least(s.report_minutes,5) end,
      'live', public.is_live(d.id),
      'lost', case when d.lost_since is not null then jsonb_build_object('since', d.lost_since, 'message', d.lost_message, 'phone', d.lost_phone) end,
      'zone', case when z.id is not null then jsonb_build_object('name', z.name, 'lat', z.lat, 'lng', z.lng, 'radius', z.radius_m, 'lock', z.lock_on_exit) end)
  from public.settings s, public.devices d left join public.zones z on z.id = d.zone_id where d.id = p_device $$;

do $$ declare f text; begin
  f := pg_get_functiondef('public.device_sync(uuid,text,jsonb,jsonb,jsonb,jsonb)'::regprocedure);
  if position('public.location_allowed(x.recorded_at)' in f)=0 then raise exception 'device_sync changed'; end if;
  execute replace(f, 'public.location_allowed(x.recorded_at)', 'public.location_allowed_for(p_device, x.recorded_at)');
  f := pg_get_functiondef('public.run_maintenance()'::regprocedure);
  if position('delete from public.device_locations' in f)=0 then raise exception 'run_maintenance changed'; end if;
  execute replace(f, 'delete from public.device_locations', 'perform public.push(''DeviceGuard: ''||d.name, ''Still outside. ''||a.message) from public.alerts a join public.devices d on d.id=a.device_id
    where a.type=''left_area'' and a.resolved_at is null and a.created_at between now()-interval ''1 hour'' and now()-interval ''4 minutes'' and exists (select 1 from public.push_config where ''left_area''=any(types));
  delete from public.device_locations');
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
  d.blocked_apps, d.allowed_apps, d.zone_id, d.live, d.lost_since, d.lost_message, d.lost_phone,
  d.live or d.lost_since is not null or exists (select 1 from public.alerts a where a.device_id=d.id and a.type='left_area' and a.resolved_at is null) live_now
from public.devices d
cross join public.settings st
left join public.device_policies dp on dp.is_default
left join public.device_policies p on p.id = coalesce(d.policy_id, dp.id)
left join public.employees e on e.id = d.employee_id
left join public.device_status s on s.device_id = d.id
left join public.employees se on se.id = s.signed_in_employee;

revoke all on function public.set_lost(uuid,boolean,text,text), public.is_live(uuid), public.location_allowed_for(uuid,timestamptz) from public, anon, authenticated;
grant execute on function public.set_lost(uuid,boolean,text,text) to authenticated;
