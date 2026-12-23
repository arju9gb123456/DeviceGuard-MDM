-- Nobody becomes admin by signing up first. The first super admin is set by hand in the SQL editor (see README).
create or replace function public.on_auth_user_created() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name) values
    (new.id, coalesce(new.email,''), coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email,''),'@',1)));
  return new;
end $$;
revoke all on function public.on_auth_user_created() from public, anon, authenticated;
