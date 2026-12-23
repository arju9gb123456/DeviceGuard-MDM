-- Roles, RLS, admin functions and device API
create function public.my_role() returns text language sql stable security definer set search_path = '' as
$$ select coalesce((select role from public.profiles where id = auth.uid()), 'none') $$;
create function public.can_view() returns boolean language sql stable set search_path = '' as
$$ select public.my_role() in ('viewer','admin','super_admin') $$;
create function public.can_manage() returns boolean language sql stable set search_path = '' as
$$ select public.my_role() in ('admin','super_admin') $$;
create function public.require_role(p_super boolean default false) returns void language plpgsql stable set search_path = '' as $$
begin
  if not coalesce(case when p_super then public.my_role() = 'super_admin' else public.can_manage() end, false) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
end $$;

-- The first login ever created becomes super_admin; everyone later waits as 'pending'.
create function public.on_auth_user_created() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(727274);
  insert into public.profiles (id, email, full_name, role) values
    (new.id, coalesce(new.email,''), coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email,''),'@',1)),
     case when exists (select 1 from public.profiles) then 'pending' else 'super_admin' end);
  return new;
end $$;
create trigger deviceguard_new_user after insert on auth.users for each row execute function public.on_auth_user_created();

-- Audit
create function public.write_audit(p_action text, p_device uuid, p_details jsonb, p_actor text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_logs (actor_id, actor, action, device_id, details)
  values (auth.uid(), coalesce(p_actor, (select email from public.profiles where id = auth.uid()), 'system'), p_action, p_device, coalesce(p_details,'{}')) $$;
create function public.audit_row() returns trigger language plpgsql security definer set search_path = '' as $$
declare n jsonb := case when tg_op='DELETE' then null else to_jsonb(new) end;
        o jsonb := case when tg_op='INSERT' then null else to_jsonb(old) end; d jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, jsonb_build_object('from', o->k, 'to', v)) into d
      from jsonb_each(n) x(k,v) where o->k is distinct from v and k not in ('updated_at','version');
    if d is null then return null; end if;
    d := d || jsonb_build_object('name', coalesce(n->>'name', n->>'email'));
  else d := jsonb_strip_nulls(jsonb_build_object('name', coalesce(n->>'name', o->>'name', n->>'email', o->>'email'))); end if;
  perform public.write_audit(tg_table_name || '.' || lower(tg_op),
    case when tg_table_name='devices' then coalesce(n->>'id', o->>'id')::uuid end, d);
  return null;
end $$;
create trigger audit after insert or update or delete on public.devices for each row execute function public.audit_row();
create trigger audit after insert or update or delete on public.employees for each row execute function public.audit_row();
create trigger audit after insert or update or delete on public.device_policies for each row execute function public.audit_row();
create trigger audit after update on public.profiles for each row execute function public.audit_row();
create trigger audit after update on public.settings for each row execute function public.audit_row();

create function public.bump_policy() returns trigger language plpgsql set search_path = '' as $$
begin new.version := old.version + 1; new.updated_at := now(); return new; end $$;
create trigger bump before update on public.device_policies for each row execute function public.bump_policy();
create function public.check_settings() returns trigger language plpgsql set search_path = '' as $$
begin
  perform now() at time zone new.timezone;
  if new.work_end <= new.work_start then raise exception 'work_end_must_be_after_start'; end if;
  if not new.work_days <@ '{1,2,3,4,5,6,7}'::int[] then raise exception 'bad_work_days'; end if;
  return new;
end $$;
create trigger chk before update on public.settings for each row execute function public.check_settings();

-- RLS: start from nothing, then open only what the panel needs
revoke all on all tables in schema public from anon, authenticated;
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname='public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  foreach t in array array['employees','device_policies','devices','device_status','device_locations','device_apps','device_commands','alerts','audit_logs','settings'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy view on public.%I for select to authenticated using ((select public.can_view()))', t);
  end loop;
end $$;
grant select on public.device_overview to authenticated;
grant select on public.profiles to authenticated;
create policy view on public.profiles for select to authenticated using (id = (select auth.uid()) or (select public.can_view()));

grant insert (code,name,phone,department,active), update (code,name,phone,department,active), delete on public.employees to authenticated;
grant insert (name,app_mode,packages,lock_wifi,block_installs,block_unknown_sources,block_factory_reset,block_usb_transfer,block_date_time,force_location,password_complexity,max_lock_seconds),
      update (name,app_mode,packages,lock_wifi,block_installs,block_unknown_sources,block_factory_reset,block_usb_transfer,block_date_time,force_location,password_complexity,max_lock_seconds),
      delete on public.device_policies to authenticated;
grant insert (name,asset_tag,serial,notes,employee_id,policy_id), update (name,asset_tag,serial,notes,employee_id,policy_id) on public.devices to authenticated;
grant update (report_minutes,offline_minutes,low_battery,location_enabled,work_hours_only,work_start,work_end,work_days,timezone,retention_days,wifi_failsafe_hours) on public.settings to authenticated;
create policy ins on public.employees for insert to authenticated with check ((select public.can_manage()));
create policy upd on public.employees for update to authenticated using ((select public.can_manage())) with check ((select public.can_manage()));
create policy del on public.employees for delete to authenticated using ((select public.can_manage()));
create policy ins on public.device_policies for insert to authenticated with check ((select public.can_manage()));
create policy upd on public.device_policies for update to authenticated using ((select public.can_manage())) with check ((select public.can_manage()));
create policy del on public.device_policies for delete to authenticated using ((select public.can_manage()) and not is_default);
create policy ins on public.devices for insert to authenticated with check ((select public.can_manage()));
create policy upd on public.devices for update to authenticated using ((select public.can_manage())) with check ((select public.can_manage()));
create policy upd on public.settings for update to authenticated using ((select public.my_role()) = 'super_admin') with check ((select public.my_role()) = 'super_admin');

-- Helpers
create function public.sha(p text) returns text language sql immutable strict set search_path = '' as
$$ select encode(sha256(convert_to(p,'UTF8')),'hex') $$;
create function public.raise_alert(p_device uuid, p_type text, p_msg text) returns void language sql set search_path = '' as $$
  insert into public.alerts (device_id,type,message) values (p_device,p_type,p_msg)
  on conflict (device_id,type) where resolved_at is null do nothing $$;
create function public.resolve_alert(p_device uuid, p_type text) returns void language sql set search_path = '' as
$$ update public.alerts set resolved_at = now() where device_id=p_device and type=p_type and resolved_at is null $$;
create function public.location_allowed(p_at timestamptz) returns boolean language sql stable set search_path = '' as $$
  select location_enabled and (not work_hours_only or (
    extract(isodow from p_at at time zone timezone)::int = any(work_days)
    and (p_at at time zone timezone)::time between work_start and work_end)) from public.settings $$;

-- ===== Admin functions =====
create function public.issue_enrollment_code(p_device uuid) returns text language plpgsql security definer set search_path = '' as $$
declare alpha text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; b bytea := extensions.gen_random_bytes(10); c text := '';
begin
  perform public.require_role();
  if not exists (select 1 from public.devices where id=p_device) then raise exception 'device_not_found'; end if;
  for i in 0..9 loop c := c || substr(alpha, (get_byte(b,i) % 32) + 1, 1); end loop;
  delete from public.enrollment_codes where device_id=p_device or expires_at < now();
  insert into public.enrollment_codes values (public.sha(c), p_device, now() + interval '24 hours', null);
  perform public.write_audit('device.enrollment_code', p_device, '{}');
  return substr(c,1,5) || '-' || substr(c,6);
end $$;
create function public.revoke_device(p_device uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role();
  update public.device_credentials set revoked_at=now() where device_id=p_device;
  delete from public.enrollment_codes where device_id=p_device;
  update public.devices set enrollment_state='revoked' where id=p_device;
  update public.device_commands set status='expired', finished_at=now() where device_id=p_device and status in ('pending','delivered');
  update public.alerts set resolved_at=now() where device_id=p_device and resolved_at is null;
end $$;
create function public.delete_device(p_device uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role(true);
  if exists (select 1 from public.devices where id=p_device and enrollment_state='active') then raise exception 'revoke_first'; end if;
  delete from public.devices where id=p_device;
end $$;
create function public.send_command(p_devices uuid[], p_type text, p_payload jsonb default '{}') returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform public.require_role(p_type = 'release');
  if p_type='message' and coalesce(length(trim(p_payload->>'text')),0) not between 1 and 500 then raise exception 'message_required'; end if;
  insert into public.device_commands (device_id,type,payload,created_by)
    select id, p_type, case when p_type='message' then jsonb_build_object('text', p_payload->>'text') else '{}'::jsonb end, auth.uid()
    from public.devices where id = any(p_devices) and enrollment_state='active';
  get diagnostics n = row_count;
  perform public.write_audit('command.'||p_type, d, '{}') from public.devices x, lateral (select x.id d) y where x.id = any(p_devices) and x.enrollment_state='active';
  return n;
end $$;
create function public.set_employee_pin(p_employee uuid, p_pin text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role();
  if p_pin !~ '^[0-9]{6,12}$' then raise exception 'pin_must_be_6_to_12_digits'; end if;
  insert into public.employee_credentials (employee_id,pin_hash) values (p_employee, extensions.crypt(p_pin, extensions.gen_salt('bf',8)))
    on conflict (employee_id) do update set pin_hash=excluded.pin_hash, failed=0, locked_until=null;
  perform public.write_audit('employee.pin_set', null, jsonb_build_object('employee_id', p_employee));
end $$;
create function public.set_recovery_pin(p_pin text) returns void language plpgsql security definer set search_path = '' as $$
declare s text := encode(extensions.gen_random_bytes(16),'hex'); h text;
begin
  perform public.require_role(true);
  if length(p_pin) < 8 then raise exception 'recovery_pin_min_8'; end if;
  h := s || p_pin;
  for i in 1..10000 loop h := public.sha(h); end loop;
  insert into public.recovery_pin values (true,s,h) on conflict (id) do update set salt=excluded.salt, hash=excluded.hash;
  perform public.write_audit('recovery_pin.set', null, '{}');
end $$;
create function public.has_recovery_pin() returns boolean language sql stable security definer set search_path = '' as
$$ select public.can_view() and exists (select 1 from public.recovery_pin) $$;
create function public.set_user_role(p_user uuid, p_role text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role(true);
  perform pg_advisory_xact_lock(727274);
  update public.profiles set role=p_role where id=p_user;
  if not exists (select 1 from public.profiles where role='super_admin') then raise exception 'last_super_admin'; end if;
end $$;
create function public.set_default_policy(p_policy uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role();
  if not exists (select 1 from public.device_policies where id=p_policy) then raise exception 'policy_not_found'; end if;
  update public.device_policies set is_default=false where is_default and id<>p_policy;
  update public.device_policies set is_default=true where id=p_policy and not is_default;
end $$;
create function public.resolve_alert_by_id(p_alert bigint) returns void language plpgsql security definer set search_path = '' as $$
begin perform public.require_role(); update public.alerts set resolved_at=now() where id=p_alert and resolved_at is null; end $$;

-- ===== Device API (called with the public key + per-device secret) =====
create function public.device_auth(p_device uuid, p_secret text) returns void language plpgsql set search_path = '' as $$
declare c public.device_credentials; h text := public.sha(p_secret);
begin
  select * into c from public.device_credentials where device_id=p_device for update;
  if c.device_id is null or h is null or h not in (c.secret_hash, coalesce(c.prev_secret_hash,'')) then raise exception 'invalid_credentials'; end if;
  if c.revoked_at is not null then raise exception 'device_revoked'; end if;
  if c.window_start > now() - interval '1 minute' and c.window_count >= 30 then raise exception 'rate_limited'; end if;
  update public.device_credentials set
    prev_secret_hash = case when h = c.secret_hash then null else c.prev_secret_hash end,
    window_start = case when c.window_start > now() - interval '1 minute' then c.window_start else now() end,
    window_count = case when c.window_start > now() - interval '1 minute' then c.window_count + 1 else 1 end
  where device_id=p_device;
end $$;

create function public.enroll_device(p_code text, p_info jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare d uuid; s text := encode(extensions.gen_random_bytes(32),'hex');
begin
  update public.enrollment_codes set used_at=now()
    where code_hash = public.sha(upper(regexp_replace(p_code,'[^A-Za-z0-9]','','g'))) and used_at is null and expires_at > now()
    returning device_id into d;
  if d is null then raise exception 'invalid_code'; end if;
  insert into public.device_credentials (device_id,secret_hash) values (d, public.sha(s))
    on conflict (device_id) do update set secret_hash=excluded.secret_hash, prev_secret_hash=null, revoked_at=null, rotated_at=now(), window_count=0;
  update public.devices set enrollment_state='active', enrolled_at=now(), manufacturer=left(p_info->>'manufacturer',80),
    model=left(p_info->>'model',80), android_version=left(p_info->>'android_version',40) where id=d;
  insert into public.device_status (device_id,last_seen_at) values (d,now())
    on conflict (device_id) do update set last_seen_at=now(), signed_in_employee=null, signed_in_at=null;
  perform public.write_audit('device.enrolled', d, p_info - 'code', 'device');
  return jsonb_build_object('device_id', d, 'secret', s);
end $$;

create function public.device_rotate_secret(p_device uuid, p_secret text) returns text language plpgsql security definer set search_path = '' as $$
declare s text := encode(extensions.gen_random_bytes(32),'hex');
begin
  perform public.device_auth(p_device,p_secret);
  -- the presented secret stays valid until the new one is used once, so a lost reply cannot lock the tablet out
  update public.device_credentials set prev_secret_hash=public.sha(p_secret), secret_hash=public.sha(s), rotated_at=now() where device_id=p_device;
  return s;
end $$;

create function public.device_employee_login(p_device uuid, p_secret text, p_code text, p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.employees; c public.employee_credentials; assigned uuid;
begin
  perform public.device_auth(p_device,p_secret);
  select * into e from public.employees where code=upper(trim(p_code)) and active;
  select * into c from public.employee_credentials where employee_id=e.id for update;
  if c.employee_id is null then return jsonb_build_object('ok',false,'error','wrong_login'); end if;
  if c.locked_until > now() then return jsonb_build_object('ok',false,'error','locked'); end if;
  if extensions.crypt(p_pin, c.pin_hash) <> c.pin_hash then
    update public.employee_credentials set failed = case when failed >= 4 then 0 else failed+1 end,
      locked_until = case when failed >= 4 then now() + interval '15 minutes' end where employee_id=e.id;
    return jsonb_build_object('ok',false,'error','wrong_login');
  end if;
  select employee_id into assigned from public.devices where id=p_device;
  if assigned is distinct from e.id then return jsonb_build_object('ok',false,'error','not_assigned'); end if;
  update public.employee_credentials set failed=0, locked_until=null where employee_id=e.id;
  update public.device_status set signed_in_employee=e.id, signed_in_at=now() where device_id=p_device;
  perform public.write_audit('employee.login', p_device, jsonb_build_object('name', e.name), 'device');
  return jsonb_build_object('ok',true,'name',e.name);
end $$;
create function public.device_employee_logout(p_device uuid, p_secret text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.device_auth(p_device,p_secret);
  update public.device_status set signed_in_employee=null, signed_in_at=null where device_id=p_device;
end $$;

create function public.device_sync(p_device uuid, p_secret text, p_status jsonb, p_locations jsonb default '[]', p_apps jsonb default null, p_results jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare st public.settings; old public.device_status; pol public.device_policies; r jsonb; cmds jsonb; l record; ps text; cmd_type text; did uuid;
begin
  perform public.device_auth(p_device,p_secret);
  select * into st from public.settings;
  if jsonb_array_length(coalesce(p_locations,'[]')) > 500 then raise exception 'too_many_locations'; end if;
  if pg_column_size(p_apps) > 200000 then raise exception 'apps_too_large'; end if;
  select * into old from public.device_status where device_id=p_device;
  ps := case when p_status->>'policy_state' in ('applied','failed','not_device_owner','released') then p_status->>'policy_state' else 'unknown' end;
  update public.device_status set last_seen_at=now(),
    battery=least(100,greatest(0,(p_status->>'battery')::int)), charging=(p_status->>'charging')::boolean,
    network=left(p_status->>'network',20), free_storage_mb=(p_status->>'free_storage_mb')::bigint, app_version=left(p_status->>'app_version',40),
    is_device_owner=coalesce((p_status->>'is_device_owner')::boolean,false),
    location_permission=(p_status->>'location_permission')::boolean, location_enabled=(p_status->>'location_enabled')::boolean,
    policy_id=(p_status->>'policy_id')::uuid, policy_version=(p_status->>'policy_version')::int, policy_state=ps,
    policy_errors=coalesce(p_status->'policy_errors','[]')
  where device_id=p_device;
  if (old.policy_id, old.policy_version, old.policy_state) is distinct from ((p_status->>'policy_id')::uuid, (p_status->>'policy_version')::int, ps) then
    perform public.write_audit('policy.'||ps, p_device, jsonb_build_object('version',p_status->'policy_version','errors',p_status->'policy_errors'), 'device');
  end if;

  -- Server repeats the work-hours check, so an old app version cannot over-collect
  insert into public.device_locations (device_id,lat,lng,accuracy,recorded_at)
    select p_device, x.lat, x.lng, x.accuracy, x.recorded_at
    from jsonb_to_recordset(coalesce(p_locations,'[]')) x(lat float8,lng float8,accuracy real,recorded_at timestamptz)
    where x.lat between -90 and 90 and x.lng between -180 and 180
      and x.recorded_at between now()-make_interval(days=>st.retention_days) and now()+interval '5 minutes'
      and public.location_allowed(x.recorded_at)
    on conflict do nothing;
  select lat,lng,accuracy,recorded_at into l from public.device_locations where device_id=p_device order by recorded_at desc limit 1;
  if found then update public.device_status set lat=l.lat,lng=l.lng,accuracy=l.accuracy,location_at=l.recorded_at where device_id=p_device; end if;

  if p_apps is not null then
    insert into public.device_apps values (p_device,p_apps,now()) on conflict (device_id) do update set apps=excluded.apps, updated_at=now();
  end if;

  for r in select * from jsonb_array_elements(coalesce(p_results,'[]')) loop
    did := null;
    update public.device_commands set status=case when (r->>'ok')::boolean then 'applied' else 'failed' end, result=left(r->>'message',300), finished_at=now()
      where id=(r->>'id')::uuid and device_id=p_device and status in ('pending','delivered','expired') returning id, type into did, cmd_type;
    if did is not null then
      perform public.write_audit('command.'||cmd_type||case when (r->>'ok')::boolean then '.applied' else '.failed' end, p_device, jsonb_build_object('message',r->>'message'), 'device');
    end if;
  end loop;

  perform public.resolve_alert(p_device,'offline');
  if (p_status->>'battery')::int <= st.low_battery and not coalesce((p_status->>'charging')::boolean,false)
    then perform public.raise_alert(p_device,'low_battery','Battery '||(p_status->>'battery')||'% and not charging');
    else perform public.resolve_alert(p_device,'low_battery'); end if;
  if st.location_enabled and not (coalesce((p_status->>'location_permission')::boolean,false) and coalesce((p_status->>'location_enabled')::boolean,false))
    then perform public.raise_alert(p_device,'location_off','Location permission or GPS is off');
    else perform public.resolve_alert(p_device,'location_off'); end if;
  if ps='failed' then perform public.raise_alert(p_device,'policy_failed','Some policy rules could not be applied');
    elsif ps<>'unknown' then perform public.resolve_alert(p_device,'policy_failed'); end if;

  -- Redeliver when a reply was lost; the tablet ignores command ids it already handled
  with due as (
    update public.device_commands set status='delivered', delivered_at=now()
    where device_id=p_device and expires_at>now() and (status='pending' or (status='delivered' and delivered_at < now()-interval '2 minutes'))
    returning id,type,payload,created_at)
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'type',type,'payload',payload) order by created_at),'[]') into cmds from due;
  select p.* into pol from public.device_policies p, public.devices d where d.id=p_device
    and case when d.policy_id is null then p.is_default else p.id=d.policy_id end;
  return jsonb_build_object('server_time',now(),'policy',to_jsonb(pol),'settings',to_jsonb(st),'commands',cmds,
    'recovery',(select jsonb_build_object('salt',salt,'hash',hash) from public.recovery_pin),
    'device_name',(select name from public.devices where id=p_device),
    'assigned_to',(select e.name from public.employees e join public.devices d on d.employee_id=e.id where d.id=p_device),
    'signed_in',(select e.name from public.employees e join public.device_status s on s.signed_in_employee=e.id where s.device_id=p_device),
    'rotate',(select rotated_at < now()-interval '30 days' from public.device_credentials where device_id=p_device));
end $$;

-- Reassigning a tablet signs the old employee out
create function public.on_reassign() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.device_status set signed_in_employee=null, signed_in_at=null where device_id=new.id and signed_in_employee is distinct from new.employee_id;
  return null;
end $$;
create trigger reassign after update of employee_id on public.devices for each row execute function public.on_reassign();

-- ===== Scheduled maintenance =====
create function public.run_maintenance() returns void language plpgsql security definer set search_path = '' as $$
declare st public.settings;
begin
  select * into st from public.settings;
  update public.device_commands set status='expired', finished_at=now() where status in ('pending','delivered') and expires_at<now();
  perform public.raise_alert(d.id,'offline','No report since '||to_char(s.last_seen_at at time zone st.timezone,'DD Mon HH24:MI'))
    from public.devices d join public.device_status s on s.device_id=d.id
    where d.enrollment_state='active' and s.last_seen_at < now()-make_interval(mins=>st.offline_minutes);
  delete from public.device_locations where recorded_at < now()-make_interval(days=>st.retention_days);
  update public.device_status set lat=null,lng=null,accuracy=null,location_at=null where location_at < now()-make_interval(days=>st.retention_days);
  delete from public.audit_logs where created_at < now()-interval '2 years';
  delete from public.alerts where resolved_at < now()-interval '180 days';
end $$;

-- Nothing is callable unless listed here
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig from pg_proc p where pronamespace='public'::regnamespace
           and not exists (select 1 from pg_depend x where x.objid=p.oid and x.deptype='e') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
grant execute on function public.my_role(), public.can_view(), public.can_manage(), public.has_recovery_pin(),
  public.issue_enrollment_code(uuid), public.revoke_device(uuid), public.delete_device(uuid), public.send_command(uuid[],text,jsonb),
  public.set_employee_pin(uuid,text), public.set_recovery_pin(text), public.set_user_role(uuid,text), public.set_default_policy(uuid),
  public.resolve_alert_by_id(bigint) to authenticated;
grant execute on function public.enroll_device(text,jsonb), public.device_sync(uuid,text,jsonb,jsonb,jsonb,jsonb),
  public.device_rotate_secret(uuid,text), public.device_employee_login(uuid,text,text,text), public.device_employee_logout(uuid,text) to anon;
