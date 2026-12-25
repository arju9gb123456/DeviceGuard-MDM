-- Handover with employee ID and PIN. The admin allots tablets; an employee sees only their own. Replaces the secret link.
drop function public.start_handover(text,jsonb), public.handover_tablets(text), public.get_handover_key(boolean), public.check_handover_key(text);
drop table public.handover_config;

alter table public.handovers add column from_employee uuid references public.employees(id) on delete set null, add column to_employee uuid references public.employees(id) on delete set null;
alter table public.settings add column handover_daily boolean not null default true, add column handover_by time not null default '20:00';
grant update (handover_daily, handover_by) on public.settings to authenticated;
alter table public.devices add column allotted_at timestamptz;
update public.devices set allotted_at = now() where employee_id is not null;
create function public.on_allot() returns trigger language plpgsql set search_path = '' as $$
begin new.allotted_at := case when new.employee_id is not null then now() end; return new; end $$;
create trigger allot_ins before insert on public.devices for each row execute function public.on_allot();
create trigger allot_upd before update on public.devices for each row when (old.employee_id is distinct from new.employee_id) execute function public.on_allot();

create table public.handover_sessions (hash text primary key, employee_id uuid not null references public.employees(id) on delete cascade, expires_at timestamptz not null);
-- One row for each tablet and working day without an entry at the time set in Settings
create table public.handover_misses (day date not null, device_id uuid not null references public.devices(id) on delete cascade, employee_id uuid not null references public.employees(id) on delete cascade, primary key (day, device_id));
alter table public.handover_sessions enable row level security;
alter table public.handover_misses enable row level security;
revoke all on public.handover_sessions, public.handover_misses from public, anon, authenticated;
grant select on public.handover_misses to authenticated;
create policy view on public.handover_misses for select to authenticated using ((select public.can_view()));

create function public.local_day(p_at timestamptz) returns date language sql stable set search_path = '' as $$ select (p_at at time zone (select timezone from public.settings))::date $$;
-- Allotted tablets and today's entry. "expected" is false on days off and on the day a tablet was allotted.
create view public.handover_today with (security_invoker = true) as
  select d.id device_id, d.name tablet, e.id employee_id, e.name employee, e.code employee_code, e.phone, h.no, h.created_at done_at, h.from_name, h.to_name,
    (s.handover_daily and extract(isodow from now() at time zone s.timezone)::int = any(s.work_days) and (d.allotted_at at time zone s.timezone)::date < (now() at time zone s.timezone)::date) expected
  from public.devices d join public.employees e on e.id = d.employee_id and e.active cross join public.settings s
  left join lateral (select x.no, x.created_at, x.from_name, x.to_name from public.handovers x where x.device_id = d.id and x.status = 'done' and (x.created_at at time zone s.timezone)::date = (now() at time zone s.timezone)::date order by x.created_at desc limit 1) h on true
  where d.enrollment_state <> 'revoked';
revoke all on public.handover_today from public, anon, authenticated;
grant select on public.handover_today to authenticated;

-- A new PIN signs the employee out everywhere
create function public.on_new_pin() returns trigger language plpgsql security definer set search_path = '' as $$
begin delete from public.handover_sessions where employee_id = new.employee_id; return null; end $$;
create trigger new_pin after update of pin_hash on public.employee_credentials for each row when (old.pin_hash is distinct from new.pin_hash) execute function public.on_new_pin();

create function public.handover_login(p_code text, p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.employees; c public.employee_credentials; t text := encode(extensions.gen_random_bytes(24),'hex');
begin
  select * into e from public.employees where code = upper(trim(p_code)) and active;
  select * into c from public.employee_credentials where employee_id = e.id for update;
  if c.employee_id is null then return jsonb_build_object('error','wrong_login'); end if;
  if c.locked_until > now() then return jsonb_build_object('error','locked'); end if;
  if extensions.crypt(coalesce(p_pin,''), c.pin_hash) <> c.pin_hash then
    update public.employee_credentials set failed = case when failed >= 4 then 0 else failed+1 end, locked_until = case when failed >= 4 then now() + interval '15 minutes' end where employee_id = e.id;
    return jsonb_build_object('error','wrong_login');
  end if;
  update public.employee_credentials set failed = 0, locked_until = null where employee_id = e.id;
  delete from public.handover_sessions where expires_at < now();
  insert into public.handover_sessions values (public.sha(t), e.id, now() + interval '12 hours');
  return jsonb_build_object('token', t);
end $$;
create function public.handover_employee(p_token text) returns public.employees language plpgsql stable security definer set search_path = '' as $$
declare e public.employees;
begin
  select x.* into e from public.handover_sessions s join public.employees x on x.id = s.employee_id where s.hash = public.sha(coalesce(p_token,'')) and s.expires_at > now() and x.active;
  if e.id is null then raise exception 'signed_out'; end if;
  return e;
end $$;
-- Phone numbers of colleagues are not sent, only whether one is on file
create function public.handover_me(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare e public.employees := public.handover_employee(p_token);
begin
  return jsonb_build_object('name', e.name, 'code', e.code, 'phone', coalesce(e.phone,''),
    'tablets', (select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name) order by d.name),'[]') from public.devices d where d.employee_id = e.id and d.enrollment_state <> 'revoked'),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'code',x.code,'phone',coalesce(x.phone,'') <> '') order by x.name),'[]') from public.employees x where x.active and x.id <> e.id));
end $$;
create function public.handover_logout(p_token text) returns void language sql security definer set search_path = '' as $$ delete from public.handover_sessions where hash = public.sha(coalesce(p_token,'')) $$;

create function public.start_handover(p_token text, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.employees := public.handover_employee(p_token); r public.employees; d public.devices; h uuid; t text := encode(extensions.gen_random_bytes(16),'hex'); fp text; tp text; a text;
begin
  if (select count(*) from public.handovers where from_employee = e.id and created_at > now() - interval '1 hour') >= 20 then raise exception 'too_many'; end if;
  select * into d from public.devices where id = (p->>'device_id')::uuid and employee_id = e.id and enrollment_state <> 'revoked';
  if d.id is null then raise exception 'not_your_tablet'; end if;
  select * into r from public.employees where id = (p->>'to')::uuid and active and id <> e.id;
  if r.id is null then raise exception 'missing_taker'; end if;
  -- Nothing may be left out
  fp := trim(coalesce(nullif(e.phone,''), p->>'from_phone','')); tp := trim(coalesce(nullif(r.phone,''), p->>'to_phone',''));
  if fp !~ '^[+0-9 -]{10,20}$' or tp !~ '^[+0-9 -]{10,20}$' then raise exception 'missing_phone'; end if;
  foreach a in array '{charger,cable,cover,pen}'::text[] loop if jsonb_typeof(p->'accessories'->a) is distinct from 'boolean' then raise exception 'missing_accessories'; end if; end loop;
  if jsonb_typeof(p->'battery') is distinct from 'number' then raise exception 'missing_battery'; end if;
  if coalesce(p->>'condition','') not in ('good','marks','damaged') then raise exception 'missing_condition'; end if;
  if length(trim(coalesce(p->>'remarks',''))) < 2 then raise exception 'missing_remarks'; end if;
  insert into public.handovers (device_id,tablet,from_employee,from_name,from_code,from_phone,to_employee,to_name,to_code,to_phone,condition,accessories,battery,remarks)
  values (d.id, d.name, e.id, e.name, e.code, fp, r.id, r.name, r.code, tp, p->>'condition', array(select k from jsonb_each(p->'accessories') x(k,v) where v = 'true'::jsonb and k = any('{charger,cable,cover,pen}') order by k), (p->>'battery')::int, trim(p->>'remarks'))
  returning id into h;
  insert into public.handover_tickets values (h, public.sha(t));
  return jsonb_build_object('id', h, 'ticket', t);
end $$;
-- Needs photo 1 (front), 2 (back) and 3 (the person taking it). The tablet is then allotted to the taker.
create or replace function public.finish_handover(p_id uuid, p_ticket text) returns bigint language plpgsql security definer set search_path = '' as $$
declare h public.handovers; f text[];
begin
  select x.* into h from public.handovers x join public.handover_tickets t on t.handover_id = x.id where x.id = p_id and x.status = 'open' and t.hash = public.sha(p_ticket) for update of x;
  if h.id is null then raise exception 'bad_link'; end if;
  select array_agg(name order by name) into f from storage.objects where bucket_id = 'handovers' and name like p_id::text || '/' || p_ticket || '/%';
  if not coalesce(f @> array[p_id::text||'/'||p_ticket||'/1.jpg', p_id::text||'/'||p_ticket||'/2.jpg', p_id::text||'/'||p_ticket||'/3.jpg'], false) then raise exception 'photos_missing'; end if;
  update public.devices set employee_id = h.to_employee where id = h.device_id and employee_id = h.from_employee;
  if not found then raise exception 'not_your_tablet'; end if;
  update public.handovers set status = 'done', photos = f where id = p_id;
  delete from public.handover_tickets where handover_id = p_id;
  update public.employees set phone = h.from_phone where id = h.from_employee and coalesce(phone,'') = '';
  update public.employees set phone = h.to_phone where id = h.to_employee and coalesce(phone,'') = '';
  delete from public.handover_misses where device_id = h.device_id and day = public.local_day(now());
  perform public.resolve_alert(h.device_id, 'handover_missing');
  perform public.write_audit('handover.added', h.device_id, jsonb_build_object('no',h.no,'from',h.from_name,'to',h.to_name), h.from_name);
  return h.no;
end $$;

-- Every 5 minutes: after the time set in Settings, note who has not filled it today. One phone alert for all of them.
create function public.check_handovers() returns void language plpgsql security definer set search_path = '' as $$
declare st public.settings; n int; m record; names text;
begin
  select * into st from public.settings;
  update public.alerts set resolved_at = now() where type = 'handover_missing' and resolved_at is null and (created_at at time zone st.timezone)::date < (now() at time zone st.timezone)::date;
  delete from public.handover_misses where day < current_date - 400;
  delete from public.handovers where status = 'open' and created_at < now() - interval '2 days';
  if not st.handover_daily or (now() at time zone st.timezone)::time < st.handover_by then return; end if;
  n := 0;
  for m in select * from public.handover_today where expected and no is null order by tablet loop
    insert into public.handover_misses values (public.local_day(now()), m.device_id, m.employee_id) on conflict do nothing;
    if found then
      n := n + 1; if n <= 5 then names := concat_ws(', ', names, m.tablet||' ('||m.employee||')'); end if;
      perform public.raise_alert(m.device_id, 'handover_missing', m.employee||' has not filled in today''s handover');
    end if;
  end loop;
  if n > 0 and exists (select 1 from public.push_config where 'handover_missing' = any(types)) then
    perform public.push('DeviceGuard: handover not filled', n||' today: '||names||case when n > 5 then ' and '||n-5||' more' else '' end);
  end if;
end $$;
create or replace function public.on_alert() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.type <> 'handover_missing' and exists (select 1 from public.push_config where new.type = any(types)) then
    perform public.push('DeviceGuard: '||(select name from public.devices where id=new.device_id), new.message);
  end if;
  return null;
end $$;
create or replace function public.set_push_types(p_types text[]) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role(true);
  if not p_types <@ '{left_area,offline,location_off,low_battery,policy_failed,switched_off,handover_missing}'::text[] then raise exception 'bad_type'; end if;
  update public.push_config set types=p_types;
end $$;
update public.push_config set types = types || 'handover_missing'::text where not 'handover_missing' = any(types);
alter table public.push_config alter column types set default '{left_area,offline,location_off,switched_off,handover_missing}';

-- Many employees at once: [{code,name,phone,department,pin,tablet}]. An existing code is updated. Returns the problems, by row.
create function public.import_employees(p_rows jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; e uuid; ok int := 0; bad jsonb := '[]'; why text;
begin
  perform public.require_role();
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'too_many'; end if;
  for r in select n, trim(coalesce(x->>'name','')) name, upper(trim(coalesce(x->>'code',''))) code, nullif(trim(x->>'phone'),'') phone, nullif(trim(x->>'department'),'') department, coalesce(trim(x->>'pin'),'') pin, coalesce(trim(x->>'tablet'),'') tablet
    from jsonb_array_elements(p_rows) with ordinality y(x,n) loop
    begin
      if r.name = '' then raise exception 'Name is missing'; end if;
      if r.code !~ '^[A-Z0-9-]{2,20}$' then raise exception 'ID must have 2 to 20 letters or digits'; end if;
      if r.pin <> '' and r.pin !~ '^[0-9]{6,12}$' then raise exception 'PIN must be 6 to 12 digits'; end if;
      if r.pin = '' and not exists (select 1 from public.employees q join public.employee_credentials c on c.employee_id = q.id where q.code = r.code) then raise exception 'PIN is missing'; end if;
      if r.tablet <> '' and (select count(*) from public.devices where lower(name) = lower(r.tablet) and enrollment_state <> 'revoked') <> 1 then raise exception 'There is no tablet named % (or more than one)', r.tablet; end if;
      insert into public.employees (code,name,phone,department) values (r.code,r.name,r.phone,r.department)
        on conflict (code) do update set name=excluded.name, phone=coalesce(excluded.phone,employees.phone), department=coalesce(excluded.department,employees.department), active=true returning id into e;
      if r.pin <> '' then perform public.set_employee_pin(e, r.pin); end if;
      if r.tablet <> '' then update public.devices set employee_id = e where lower(name) = lower(r.tablet) and enrollment_state <> 'revoked'; end if;
      ok := ok + 1;
    exception when raise_exception then bad := bad || jsonb_build_object('row', r.n, 'code', r.code, 'why', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('ok', ok, 'bad', bad);
end $$;
create function public.employees_with_pin() returns setof uuid language sql stable security definer set search_path = '' as $$ select employee_id from public.employee_credentials where (select public.can_view()) $$;

revoke all on function public.on_allot(), public.on_new_pin(), public.local_day(timestamptz), public.handover_employee(text), public.check_handovers(), public.handover_login(text,text), public.handover_me(text), public.handover_logout(text), public.start_handover(text,jsonb), public.import_employees(jsonb), public.employees_with_pin() from public, anon, authenticated;
grant execute on function public.handover_login(text,text), public.handover_me(text), public.handover_logout(text), public.start_handover(text,jsonb) to anon, authenticated;
grant execute on function public.import_employees(jsonb), public.employees_with_pin() to authenticated;
do $$ begin if exists (select 1 from pg_extension where extname = 'pg_cron') then perform cron.schedule('deviceguard-handovers', '*/5 * * * *', 'select public.check_handovers()'); end if; end $$;
