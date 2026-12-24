-- Tablets install a new app version by themselves (applied to the live project together with 0009)
alter table public.settings add column auto_update boolean not null default true;
grant update (auto_update) on public.settings to authenticated;
