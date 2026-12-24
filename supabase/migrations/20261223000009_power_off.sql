-- "Switching the tablet off" as a rule, and an alert when a tablet is switched off anyway
alter table public.device_policies add column block_power_off boolean not null default false;
grant insert (block_power_off), update (block_power_off) on public.device_policies to authenticated;

create function public.on_power_event() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.type = 'boot' then
    perform public.resolve_alert(new.device_id, 'switched_off');
  elsif new.at > now() - interval '30 minutes'
    -- a restart ordered by the admin is not an alert
    and not exists (select 1 from public.device_commands c where c.device_id = new.device_id and c.type = 'reboot' and c.created_at > new.at - interval '1 hour' and coalesce(c.finished_at, now()) > new.at - interval '3 minutes')
    and not exists (select 1 from public.device_events e where e.device_id = new.device_id and e.type = 'boot' and e.at > new.at) then
    perform public.raise_alert(new.device_id, 'switched_off', 'The tablet was switched off');
  end if;
  return null;
end $$;
revoke all on function public.on_power_event() from public, anon, authenticated;
create trigger power after insert on public.device_events for each row when (new.type in ('boot','shutdown')) execute function public.on_power_event();

create or replace function public.set_push_types(p_types text[]) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_role(true);
  if not p_types <@ '{left_area,offline,location_off,low_battery,policy_failed,switched_off}'::text[] then raise exception 'bad_type'; end if;
  update public.push_config set types=p_types;
end $$;
update public.push_config set types = types || 'switched_off'::text where not 'switched_off' = any(types);
alter table public.push_config alter column types set default '{left_area,offline,location_off,switched_off}';
