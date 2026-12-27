-- One tablet, several people (staff rotate). tablet_staff lists who may use a tablet; devices.employee_id is who has it now.
create table public.tablet_staff (
  device_id uuid not null references public.devices(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (device_id, employee_id));
create index on public.tablet_staff (employee_id);
alter table public.tablet_staff enable row level security;
revoke all on public.tablet_staff from public, anon, authenticated;
grant select on public.tablet_staff to authenticated;
create policy view on public.tablet_staff for select to authenticated using ((select public.can_view()));
insert into public.tablet_staff select id, employee_id, coalesce(allotted_at, now()) from public.devices where employee_id is not null;

-- Whoever has a tablet is always on its list
create function public.on_holder() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.employee_id is not null then insert into public.tablet_staff (device_id, employee_id) values (new.id, new.employee_id) on conflict do nothing; end if;
  return null;
end $$;
create trigger holder_ins after insert on public.devices for each row execute function public.on_holder();
create trigger holder_upd after update of employee_id on public.devices for each row when (old.employee_id is distinct from new.employee_id) execute function public.on_holder();
-- Someone taken off the list no longer has the tablet and is signed out on it
create function public.on_staff_removed() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.devices set employee_id = null where id = old.device_id and employee_id = old.employee_id;
  update public.device_status set signed_in_employee = null, signed_in_at = null where device_id = old.device_id and signed_in_employee = old.employee_id;
  return null;
end $$;
create trigger staff_del after delete on public.tablet_staff for each row execute function public.on_staff_removed();

-- The full list for one tablet, or for one person. A tablet with a single person is with that person.
create function public.staff_changed(p_devices uuid[]) returns void language sql set search_path = '' as $$
  update public.devices d set employee_id = (select t.employee_id from public.tablet_staff t where t.device_id = d.id)
  where d.id = any(p_devices) and d.employee_id is null and (select count(*) from public.tablet_staff t where t.device_id = d.id) = 1 $$;
create function public.set_tablet_staff(p_device uuid, p_people uuid[]) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role();
  delete from public.tablet_staff where device_id = p_device and employee_id <> all(p_people);
  insert into public.tablet_staff (device_id, employee_id) select p_device, x from unnest(p_people) x on conflict do nothing;
  perform public.staff_changed(array[p_device]);
  perform public.write_audit('device.people', p_device, jsonb_build_object('people', (select coalesce(string_agg(e.name, ', ' order by e.name), 'nobody') from public.tablet_staff t join public.employees e on e.id = t.employee_id where t.device_id = p_device)));
end $$;
create function public.set_employee_tablets(p_employee uuid, p_devices uuid[]) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role();
  delete from public.tablet_staff where employee_id = p_employee and device_id <> all(p_devices);
  insert into public.tablet_staff (device_id, employee_id) select x, p_employee from unnest(p_devices) x on conflict do nothing;
  perform public.staff_changed(p_devices);
  perform public.write_audit('employee.tablets', null, jsonb_build_object('name', (select name from public.employees where id = p_employee), 'tablets', (select coalesce(string_agg(d.name, ', ' order by d.name), 'none') from public.tablet_staff t join public.devices d on d.id = t.device_id where t.employee_id = p_employee)));
end $$;

-- Panel: everyone on the tablet, next to who has it now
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
  array(select x.name from public.tablet_staff t join public.employees x on x.id = t.employee_id where t.device_id = d.id order by x.name) staff
from public.devices d
cross join public.settings st
left join public.device_policies dp on dp.is_default
left join public.device_policies p on p.id = coalesce(d.policy_id, dp.id)
left join public.employees e on e.id = d.employee_id
left join public.device_status s on s.device_id = d.id
left join public.employees se on se.id = s.signed_in_employee;

-- On the tablet: everyone on the list can sign in, and the app shows the whole list
do $$ declare f text; g text; begin
  f := pg_get_functiondef('public.device_employee_login(uuid,text,text,text)'::regprocedure);
  g := replace(f, 'select employee_id into assigned from public.devices where id=p_device;', 'select employee_id into assigned from public.tablet_staff where device_id=p_device and employee_id=e.id;');
  if g = f then raise exception 'login not changed'; end if; execute g;
  f := pg_get_functiondef('public.device_sync(uuid,text,jsonb,jsonb,jsonb,jsonb)'::regprocedure);
  g := replace(f, '(select e.name from public.employees e join public.devices d on d.employee_id=e.id where d.id=p_device)', '(select string_agg(e.name, '', '' order by e.name) from public.employees e join public.tablet_staff t on t.employee_id=e.id where t.device_id=p_device)');
  if g = f then raise exception 'sync not changed'; end if; execute g;
end $$;

-- Handover page: everyone on the tablet's list sees it and can hand it to someone else on the list
alter table public.handovers add column holder_id uuid, add column holder_name text, add column spots jsonb, add column place text;
comment on column public.handovers.holder_id is 'Who had the tablet according to the records when this entry was started';
comment on column public.handovers.spots is 'Where each photo was taken: [{lat,lng,acc,at}]';
comment on column public.handovers.place is 'The area all photos were taken in, empty when outside, null when not known';
-- The first area that holds every spot. The phone''s own uncertainty counts in its favour, up to 200 m.
create function public.spots_place(p jsonb) returns text language sql stable set search_path = '' as $$
  select case when exists (select 1 from public.zones) then coalesce((select z.name from public.zones z where not exists (
    select 1 from jsonb_array_elements(p) s where z.radius_m + least((s->>'acc')::float, 200) < 12742000 * asin(least(1, sqrt(power(sin(radians((s->>'lat')::float - z.lat)/2),2) + cos(radians((s->>'lat')::float))*cos(radians(z.lat))*power(sin(radians((s->>'lng')::float - z.lng)/2),2))))) order by z.radius_m limit 1), '') end $$;
create or replace function public.handover_me(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.employees := public.handover_employee(p_token);
begin
  return jsonb_build_object('name', e.name, 'code', e.code, 'phone', coalesce(e.phone,''),
    'tablets', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'mine', d.employee_id is not distinct from e.id, 'holder', h.name,
        'people', (select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'code',x.code,'phone',coalesce(x.phone,'') <> '') order by x.name),'[]') from public.tablet_staff s join public.employees x on x.id = s.employee_id where s.device_id = d.id and x.active and x.id <> e.id)) order by d.name),'[]')
      from public.tablet_staff t join public.devices d on d.id = t.device_id left join public.employees h on h.id = d.employee_id where t.employee_id = e.id and d.enrollment_state <> 'revoked'));
end $$;
create or replace function public.start_handover(p_token text, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.employees := public.handover_employee(p_token); r public.employees; d public.devices; h uuid; t text := encode(extensions.gen_random_bytes(16),'hex'); fp text; tp text; a text;
begin
  if (select count(*) from public.handovers where from_employee = e.id and created_at > now() - interval '1 hour') >= 20 then raise exception 'too_many'; end if;
  select x.* into d from public.devices x join public.tablet_staff s on s.device_id = x.id and s.employee_id = e.id where x.id = (p->>'device_id')::uuid and x.enrollment_state <> 'revoked';
  if d.id is null then raise exception 'not_your_tablet'; end if;
  select x.* into r from public.employees x join public.tablet_staff s on s.employee_id = x.id and s.device_id = d.id where x.id = (p->>'to')::uuid and x.active and x.id <> e.id;
  if r.id is null then raise exception 'missing_taker'; end if;
  -- Nothing may be left out
  fp := trim(coalesce(nullif(e.phone,''), p->>'from_phone','')); tp := trim(coalesce(nullif(r.phone,''), p->>'to_phone',''));
  if fp !~ '^[+0-9 -]{10,20}$' or tp !~ '^[+0-9 -]{10,20}$' then raise exception 'missing_phone'; end if;
  foreach a in array '{charger,cable,cover,pen}'::text[] loop if jsonb_typeof(p->'accessories'->a) is distinct from 'boolean' then raise exception 'missing_accessories'; end if; end loop;
  if jsonb_typeof(p->'battery') is distinct from 'number' then raise exception 'missing_battery'; end if;
  if coalesce(p->>'condition','') not in ('good','marks','damaged') then raise exception 'missing_condition'; end if;
  if length(trim(coalesce(p->>'remarks',''))) < 2 then raise exception 'missing_remarks'; end if;
  if jsonb_typeof(p->'spots') is distinct from 'array' then raise exception 'missing_spots'; end if;
  if jsonb_array_length(p->'spots') not between 3 and 6 or exists (select 1 from jsonb_array_elements(p->'spots') s where jsonb_typeof(s->'lat') is distinct from 'number' or jsonb_typeof(s->'lng') is distinct from 'number' or jsonb_typeof(s->'acc') is distinct from 'number') then raise exception 'missing_spots'; end if;
  if exists (select 1 from jsonb_array_elements(p->'spots') s where abs((s->>'lat')::float) > 90 or abs((s->>'lng')::float) > 180 or (s->>'acc')::float < 0) then raise exception 'missing_spots'; end if;
  insert into public.handovers (device_id,tablet,from_employee,from_name,from_code,from_phone,to_employee,to_name,to_code,to_phone,condition,accessories,battery,remarks,holder_id,holder_name,spots,place)
  values (d.id, d.name, e.id, e.name, e.code, fp, r.id, r.name, r.code, tp, p->>'condition', array(select k from jsonb_each(p->'accessories') x(k,v) where v = 'true'::jsonb and k = any('{charger,cable,cover,pen}') order by k), (p->>'battery')::int, trim(p->>'remarks'), d.employee_id, (select name from public.employees where id = d.employee_id),
    (select jsonb_agg(jsonb_build_object('lat',s->'lat','lng',s->'lng','acc',s->'acc','at',left(s->>'at',30))) from jsonb_array_elements(p->'spots') s), public.spots_place(p->'spots'))
  returning id into h;
  insert into public.handover_tickets values (h, public.sha(t));
  return jsonb_build_object('id', h, 'ticket', t);
end $$;
create or replace function public.finish_handover(p_id uuid, p_ticket text) returns bigint language plpgsql security definer set search_path = '' as $$
declare h public.handovers; f text[];
begin
  select x.* into h from public.handovers x join public.handover_tickets t on t.handover_id = x.id where x.id = p_id and t.hash = public.sha(p_ticket) for update of x;
  if h.id is null then raise exception 'bad_link'; end if;
  -- Sent twice because the first answer got lost: the entry is there already
  if h.status = 'done' then return h.no; end if;
  select array_agg(name order by name) into f from storage.objects where bucket_id = 'handovers' and name like p_id::text || '/' || p_ticket || '/%';
  if not coalesce(f @> array[p_id::text||'/'||p_ticket||'/1.jpg', p_id::text||'/'||p_ticket||'/2.jpg', p_id::text||'/'||p_ticket||'/3.jpg'], false) then raise exception 'photos_missing'; end if;
  if (select count(*) from public.tablet_staff where device_id = h.device_id and employee_id in (h.from_employee, h.to_employee)) <> 2 then raise exception 'not_your_tablet'; end if;
  -- Someone else recorded a handover of this tablet in the meantime
  update public.devices set employee_id = h.to_employee where id = h.device_id and enrollment_state <> 'revoked' and employee_id is not distinct from h.holder_id;
  if not found then raise exception 'holder_changed'; end if;
  update public.handovers set status = 'done', photos = f where id = p_id;
  delete from public.handover_tickets t using public.handovers x where x.id = t.handover_id and x.status = 'done' and x.created_at < now() - interval '1 day';
  update public.employees set phone = h.from_phone where id = h.from_employee and coalesce(phone,'') = '';
  update public.employees set phone = h.to_phone where id = h.to_employee and coalesce(phone,'') = '';
  delete from public.handover_misses where device_id = h.device_id and day = public.local_day(now());
  perform public.resolve_alert(h.device_id, 'handover_missing');
  perform public.write_audit('handover.added', h.device_id, jsonb_build_object('no',h.no,'from',h.from_name,'to',h.to_name), h.from_name);
  return h.no;
end $$;

-- Daily check: one entry a day for each tablet with people. A miss is noted against whoever has it, if known.
alter table public.handover_misses alter column employee_id drop not null;
drop view public.handover_today;
create view public.handover_today with (security_invoker = true) as
  select d.id device_id, d.name tablet, e.id employee_id, e.name employee, e.code employee_code, e.phone, l.staff, h.no, h.created_at done_at, h.from_name, h.to_name,
    (s.handover_daily and extract(isodow from now() at time zone s.timezone)::int = any(s.work_days) and (l.since at time zone s.timezone)::date < (now() at time zone s.timezone)::date) expected
  from public.devices d cross join public.settings s
  join lateral (select min(t.added_at) since, array_agg(x.name order by x.name) staff from public.tablet_staff t join public.employees x on x.id = t.employee_id and x.active where t.device_id = d.id having count(*) > 0) l on true
  left join public.employees e on e.id = d.employee_id and e.active
  left join lateral (select x.no, x.created_at, x.from_name, x.to_name from public.handovers x where x.device_id = d.id and x.status = 'done' and (x.created_at at time zone s.timezone)::date = (now() at time zone s.timezone)::date order by x.created_at desc limit 1) h on true
  where d.enrollment_state <> 'revoked';
revoke all on public.handover_today from public, anon, authenticated;
grant select on public.handover_today to authenticated;
drop trigger allot_ins on public.devices; drop trigger allot_upd on public.devices; drop function public.on_allot(); alter table public.devices drop column allotted_at;
do $$ declare f text; g text; begin
  f := pg_get_functiondef('public.check_handovers()'::regprocedure);
  g := replace(replace(f, 'm.tablet||'' (''||m.employee||'')''', 'm.tablet||coalesce('' (''||m.employee||'')'','''')'), 'm.employee||'' has not filled in today''''s handover''', 'coalesce(''No handover today. ''||m.employee||'' has the tablet.'',''No handover today'')');
  if g = f or position('No handover today. ' in g) = 0 or position('coalesce('' (''' in g) = 0 then raise exception 'check not changed'; end if; execute g;
  -- Excel import: several tablets in one cell, separated by ; and added to the ones the person already has
  f := pg_get_functiondef('public.import_employees(jsonb)'::regprocedure);
  g := replace(f, 'if r.tablet <> '''' and (select count(*) from public.devices where lower(name) = lower(r.tablet) and enrollment_state <> ''revoked'') <> 1 then raise exception ''There is no tablet named % (or more than one)'', r.tablet; end if;',
    'foreach w in array regexp_split_to_array(r.tablet, ''\s*[;,]\s*'') loop if w <> '''' and (select count(*) from public.devices where lower(name) = lower(w) and enrollment_state <> ''revoked'') <> 1 then raise exception ''There is no tablet named % (or more than one)'', w; end if; end loop;');
  if g = f then raise exception 'import check not changed'; end if; f := g;
  g := replace(f, 'update public.devices set employee_id = e where lower(name) = lower(r.tablet) and enrollment_state <> ''revoked'';',
    'ds := array(select id from public.devices where lower(name) = any(regexp_split_to_array(lower(r.tablet), ''\s*[;,]\s*'')) and enrollment_state <> ''revoked''); insert into public.tablet_staff (device_id, employee_id) select x, e from unnest(ds) x on conflict do nothing; perform public.staff_changed(ds);');
  if g = f then raise exception 'import not changed'; end if; f := g;
  g := replace(f, 'why text;', 'w text; ds uuid[];'); if g = f then raise exception 'import vars not changed'; end if; execute g;
end $$;

revoke all on function public.on_holder(), public.on_staff_removed(), public.staff_changed(uuid[]), public.spots_place(jsonb), public.set_tablet_staff(uuid,uuid[]), public.set_employee_tablets(uuid,uuid[]) from public, anon, authenticated;
grant execute on function public.set_tablet_staff(uuid,uuid[]), public.set_employee_tablets(uuid,uuid[]) to authenticated;
