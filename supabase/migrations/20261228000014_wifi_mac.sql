-- The tablet's own Wi-Fi address, and the one its current network sees (Android can use a made-up one for each network)
alter table public.device_status add column wifi_mac text, add column wifi_mac_used text;
create function public.clean_mac(p text) returns text language sql immutable set search_path = '' as $$ select case when upper(p) ~ '^([0-9A-F]{2}:){5}[0-9A-F]{2}$' then upper(p) end $$;
revoke all on function public.clean_mac(text) from public, anon, authenticated;
do $$ declare f text; g text; begin
  f := pg_get_functiondef('public.device_sync(uuid,text,jsonb,jsonb,jsonb,jsonb)'::regprocedure);
  g := replace(f, 'policy_errors=coalesce(p_status->''policy_errors'',''[]'')', 'policy_errors=coalesce(p_status->''policy_errors'',''[]''), wifi_mac=coalesce(public.clean_mac(p_status->>''wifi_mac''),wifi_mac), wifi_mac_used=coalesce(public.clean_mac(p_status->>''wifi_mac_used''),wifi_mac_used)');
  if g = f then raise exception 'sync not changed'; end if; execute g;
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
  d.live or d.lost_since is not null or exists (select 1 from public.alerts a where a.device_id=d.id and a.type='left_area' and a.resolved_at is null) live_now,
  array(select x.name from public.tablet_staff t join public.employees x on x.id = t.employee_id where t.device_id = d.id order by x.name) staff,
  s.wifi_mac, s.wifi_mac_used
from public.devices d
cross join public.settings st
left join public.device_policies dp on dp.is_default
left join public.device_policies p on p.id = coalesce(d.policy_id, dp.id)
left join public.employees e on e.id = d.employee_id
left join public.device_status s on s.device_id = d.id
left join public.employees se on se.id = s.signed_in_employee;
