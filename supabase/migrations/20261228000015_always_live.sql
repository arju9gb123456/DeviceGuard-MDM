-- Live tracking for every tablet, always. App versions up to 1.0.123 know only "live" (every 10 seconds), so they keep the old meaning.
-- Newer ones use "steady" and choose the pace themselves: moving 10 seconds, still a minute, battery nearly empty 5 minutes.
alter table public.settings add column always_live boolean not null default false;
grant update (always_live) on public.settings to authenticated;
do $$ declare f text; g text; begin
  f := pg_get_functiondef('public.device_settings(uuid)'::regprocedure);
  g := replace(f, '''live'', public.is_live(d.id),', '''live'', public.is_live(d.id), ''steady'', s.always_live or d.live, ''urgent'', d.lost_since is not null or exists (select 1 from public.alerts a where a.device_id = d.id and a.type = ''left_area'' and a.resolved_at is null),');
  if g = f then raise exception 'settings not changed'; end if; execute g;

  f := pg_get_functiondef('public.device_sync(uuid,text,jsonb,jsonb,jsonb,jsonb)'::regprocedure);
  -- The newest place comes with every report as "here", so the history does not grow while a tablet lies still
  g := replace(f, 'if found then update public.device_status set lat=l.lat,lng=l.lng,accuracy=l.accuracy,location_at=l.recorded_at where device_id=p_device; end if;',
    'if found then update public.device_status set lat=l.lat,lng=l.lng,accuracy=l.accuracy,location_at=l.recorded_at where device_id=p_device and (location_at is null or location_at < l.recorded_at); end if;
  update public.device_status s set lat=h.lat,lng=h.lng,accuracy=h.accuracy,location_at=h.at from jsonb_to_record(coalesce(p_status->''here'',''{}'')) h(lat float8,lng float8,accuracy real,at timestamptz)
    where s.device_id=p_device and h.lat between -90 and 90 and h.lng between -180 and 180 and h.at between now()-interval ''15 minutes'' and now()+interval ''5 minutes''
      and public.location_allowed_for(p_device,h.at) and (s.location_at is null or s.location_at < h.at);');
  if g = f then raise exception 'place not changed'; end if; f := g;
  -- A tablet that already has everything gets a short answer
  g := replace(f, 'return jsonb_build_object(''server_time'',now(),''policy'',', 'body := jsonb_build_object(''policy'',');
  if g = f then raise exception 'answer not changed'; end if; f := g;
  g := replace(f, '''commands'',cmds,', ''); if g = f then raise exception 'commands not changed'; end if; f := g;
  g := replace(f, 'where s.device_id=p_device),
    ''rotate'',(select rotated_at < now()-interval ''30 days'' from public.device_credentials where device_id=p_device));', 'where s.device_id=p_device));
  mark := md5(body::text);
  return case when p_status->>''have'' = mark then ''{"same":true}''::jsonb else body||jsonb_build_object(''have'',mark) end
    || jsonb_build_object(''server_time'',now(),''commands'',cmds,''rotate'',(select rotated_at < now()-interval ''30 days'' from public.device_credentials where device_id=p_device));');
  if g = f then raise exception 'return not changed'; end if; f := g;
  g := replace(f, 'cmd_type text; did uuid;', 'cmd_type text; did uuid; body jsonb; mark text;'); if g = f then raise exception 'variables not changed'; end if; execute g;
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
  d.live or st.always_live or d.lost_since is not null or exists (select 1 from public.alerts a where a.device_id=d.id and a.type='left_area' and a.resolved_at is null) live_now,
  array(select x.name from public.tablet_staff t join public.employees x on x.id = t.employee_id where t.device_id = d.id order by x.name) staff,
  s.wifi_mac, s.wifi_mac_used,
  d.lost_since is not null or exists (select 1 from public.alerts a where a.device_id=d.id and a.type='left_area' and a.resolved_at is null) urgent
from public.devices d
cross join public.settings st
left join public.device_policies dp on dp.is_default
left join public.device_policies p on p.id = coalesce(d.policy_id, dp.id)
left join public.employees e on e.id = d.employee_id
left join public.device_status s on s.device_id = d.id
left join public.employees se on se.id = s.signed_in_employee;
