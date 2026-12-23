-- Block or allow single apps on one tablet, on top of its policy; block websites in Chrome and Edge
alter table public.device_policies add column blocked_sites text[] not null default '{}';
grant insert (blocked_sites), update (blocked_sites) on public.device_policies to authenticated;
alter table public.devices add column blocked_apps text[] not null default '{}', add column allowed_apps text[] not null default '{}', add column block_rev int not null default 0;

create function public.effective_policy(p_device uuid) returns jsonb language sql stable set search_path = '' as $$
  select to_jsonb(p) || jsonb_build_object('version', p.version + d.block_rev, 'packages', (
    select coalesce(jsonb_agg(distinct x), '[]') from unnest(case when p.app_mode='allowlist' then p.packages || d.allowed_apps else p.packages || d.blocked_apps end) x
    where x <> all (case when p.app_mode='allowlist' then d.blocked_apps else d.allowed_apps end)))
  from public.devices d join public.device_policies p on case when d.policy_id is null then p.is_default else p.id = d.policy_id end
  where d.id = p_device $$;

create function public.set_app_block(p_device uuid, p_package text, p_blocked boolean) returns void language plpgsql security definer set search_path = '' as $$
declare by_policy boolean;
begin
  perform public.require_role();
  if p_package !~ '^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$' then raise exception 'bad_package'; end if;
  select (p.app_mode='allowlist') <> (p_package = any(p.packages)) into by_policy
    from public.devices d join public.device_policies p on case when d.policy_id is null then p.is_default else p.id = d.policy_id end where d.id = p_device;
  if by_policy is null then raise exception 'device_not_found'; end if;
  update public.devices set block_rev = block_rev + 1,
    blocked_apps = array_remove(blocked_apps, p_package) || case when p_blocked and not by_policy then array[p_package] else '{}' end,
    allowed_apps = array_remove(allowed_apps, p_package) || case when by_policy and not p_blocked then array[p_package] else '{}' end
  where id = p_device;
end $$;
revoke all on function public.effective_policy(uuid), public.set_app_block(uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.set_app_block(uuid,text,boolean) to authenticated;

do $$ declare f text := pg_get_functiondef('public.device_sync(uuid,text,jsonb,jsonb,jsonb,jsonb)'::regprocedure); begin
  if position('to_jsonb(pol)' in f) = 0 then raise exception 'device_sync changed'; end if;
  execute replace(f, 'to_jsonb(pol)', 'public.effective_policy(p_device)');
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
  d.blocked_apps, d.allowed_apps
from public.devices d
cross join public.settings st
left join public.device_policies dp on dp.is_default
left join public.device_policies p on p.id = coalesce(d.policy_id, dp.id)
left join public.employees e on e.id = d.employee_id
left join public.device_status s on s.device_id = d.id
left join public.employees se on se.id = s.signed_in_employee;
