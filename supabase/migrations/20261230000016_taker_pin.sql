-- Nobody gets a tablet without knowing it: the person taking it confirms the entry with their own PIN.
alter table public.handovers add column accepted_at timestamptz;
comment on column public.handovers.accepted_at is 'When the person taking the tablet entered their PIN; null on entries from before this was asked';
-- Answers instead of raising, so that wrong tries are counted. The count is the one of the sign-in: five wrong ones lock for 15 minutes.
create function public.accept_handover(p_id uuid, p_ticket text, p_pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare h public.handovers; c public.employee_credentials;
begin
  select x.* into h from public.handovers x join public.handover_tickets t on t.handover_id = x.id where x.id = p_id and t.hash = public.sha(p_ticket);
  if h.id is null then raise exception 'bad_link'; end if;
  if h.accepted_at is not null then return jsonb_build_object('ok', true); end if;
  select * into c from public.employee_credentials where employee_id = h.to_employee for update;
  if c.employee_id is null then return jsonb_build_object('error','no_pin'); end if;
  if c.locked_until > now() then return jsonb_build_object('error','locked'); end if;
  if extensions.crypt(coalesce(p_pin,''), c.pin_hash) <> c.pin_hash then
    update public.employee_credentials set failed = case when failed >= 4 then 0 else failed+1 end, locked_until = case when failed >= 4 then now() + interval '15 minutes' end where employee_id = h.to_employee;
    return jsonb_build_object('error', case when c.failed >= 4 then 'locked' else 'wrong_pin' end);
  end if;
  update public.employee_credentials set failed = 0, locked_until = null where employee_id = h.to_employee;
  update public.handovers set accepted_at = now() where id = p_id;
  return jsonb_build_object('ok', true);
end $$;
do $$ declare f text; g text; begin
  f := pg_get_functiondef('public.finish_handover(uuid,text)'::regprocedure);
  g := replace(f, 'raise exception ''photos_missing''; end if;', 'raise exception ''photos_missing''; end if;
  if h.accepted_at is null then raise exception ''not_accepted''; end if;');
  if g = f then raise exception 'finish not changed'; end if; execute g;
  f := pg_get_functiondef('public.handover_me(text)'::regprocedure);
  g := replace(f, '''phone'',coalesce(x.phone,'''') <> '''')', '''phone'',coalesce(x.phone,'''') <> '''',''pin'',exists (select 1 from public.employee_credentials c where c.employee_id = x.id))');
  if g = f then raise exception 'me not changed'; end if; execute g;
end $$;
revoke all on function public.accept_handover(uuid,text,text) from public, anon, authenticated;
grant execute on function public.accept_handover(uuid,text,text) to anon, authenticated;
