-- DeviceGuard schema | Made by Arjun Ahirwar
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  role text not null default 'pending' check (role in ('pending','viewer','admin','super_admin')),
  created_at timestamptz not null default now()
);

create table public.employees (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9-]{2,20}$'),
  name text not null check (length(trim(name)) > 0),
  phone text, department text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.employee_credentials (
  employee_id uuid primary key references public.employees(id) on delete cascade,
  pin_hash text not null, failed int not null default 0, locked_until timestamptz
);

create table public.device_policies (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  is_default boolean not null default false,
  version int not null default 1,
  app_mode text not null default 'blocklist' check (app_mode in ('blocklist','allowlist')),
  packages text[] not null default '{}',
  lock_wifi boolean not null default false,
  block_installs boolean not null default false,
  block_unknown_sources boolean not null default true,
  block_factory_reset boolean not null default false,
  block_usb_transfer boolean not null default false,
  block_date_time boolean not null default false,
  force_location boolean not null default true,
  password_complexity text not null default 'none' check (password_complexity in ('none','low','medium','high')),
  max_lock_seconds int not null default 0 check (max_lock_seconds = 0 or max_lock_seconds between 15 and 3600),
  updated_at timestamptz not null default now()
);
create unique index one_default_policy on public.device_policies (is_default) where is_default;

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  name text not null, asset_tag text unique, serial text, notes text,
  manufacturer text, model text, android_version text,
  employee_id uuid references public.employees(id) on delete set null,
  policy_id uuid references public.device_policies(id) on delete set null,
  enrollment_state text not null default 'pending' check (enrollment_state in ('pending','active','revoked')),
  enrolled_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.device_status (
  device_id uuid primary key references public.devices(id) on delete cascade,
  last_seen_at timestamptz, battery int, charging boolean, network text, free_storage_mb bigint,
  app_version text, is_device_owner boolean not null default false,
  location_permission boolean, location_enabled boolean,
  policy_id uuid, policy_version int, policy_state text not null default 'unknown',
  policy_errors jsonb not null default '[]',
  signed_in_employee uuid references public.employees(id) on delete set null, signed_in_at timestamptz,
  lat double precision, lng double precision, accuracy real, location_at timestamptz
);
create table public.device_locations (
  id bigint generated always as identity primary key,
  device_id uuid not null references public.devices(id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  accuracy real, recorded_at timestamptz not null, received_at timestamptz not null default now(),
  unique (device_id, recorded_at)
);
create index on public.device_locations (recorded_at);
create table public.device_apps (
  device_id uuid primary key references public.devices(id) on delete cascade,
  apps jsonb not null default '[]', updated_at timestamptz not null default now()
);
create table public.device_credentials (
  device_id uuid primary key references public.devices(id) on delete cascade,
  secret_hash text not null, prev_secret_hash text,
  rotated_at timestamptz not null default now(), revoked_at timestamptz,
  window_start timestamptz not null default now(), window_count int not null default 0
);
create table public.enrollment_codes (
  code_hash text primary key,
  device_id uuid not null references public.devices(id) on delete cascade,
  expires_at timestamptz not null, used_at timestamptz
);
create table public.device_commands (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  type text not null check (type in ('sync','lock','ring','message','reboot','clear_restrictions','release')),
  payload jsonb not null default '{}',
  status text not null default 'pending' check (status in ('pending','delivered','applied','failed','expired')),
  result text, created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(), delivered_at timestamptz, finished_at timestamptz,
  expires_at timestamptz not null default now() + interval '24 hours'
);
create index on public.device_commands (device_id, status);
create index on public.device_commands (created_at desc);
create table public.alerts (
  id bigint generated always as identity primary key,
  device_id uuid not null references public.devices(id) on delete cascade,
  type text not null, message text not null,
  created_at timestamptz not null default now(), resolved_at timestamptz
);
create unique index one_open_alert on public.alerts (device_id, type) where resolved_at is null;
create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid, actor text not null, action text not null,
  device_id uuid, details jsonb not null default '{}', created_at timestamptz not null default now()
);
create index on public.audit_logs (created_at desc);

create table public.settings (
  id boolean primary key default true check (id),
  report_minutes int not null default 15 check (report_minutes between 5 and 240),
  offline_minutes int not null default 45 check (offline_minutes between 15 and 10080),
  low_battery int not null default 20 check (low_battery between 5 and 90),
  location_enabled boolean not null default true,
  work_hours_only boolean not null default true,
  work_start time not null default '09:00', work_end time not null default '18:00',
  work_days int[] not null default '{1,2,3,4,5,6}',
  timezone text not null default 'Asia/Kolkata',
  retention_days int not null default 90 check (retention_days between 1 and 730),
  wifi_failsafe_hours int not null default 24 check (wifi_failsafe_hours between 1 and 168)
);
insert into public.settings default values;
create table public.recovery_pin (
  id boolean primary key default true check (id), salt text not null, hash text not null
);
insert into public.device_policies (name, is_default, packages)
values ('Standard', true, '{com.google.android.youtube}');

create view public.device_overview with (security_invoker = true) as
select d.id, d.name, d.asset_tag, d.serial, d.notes, d.manufacturer, d.model, d.android_version,
  d.employee_id, e.name employee_name, e.code employee_code, e.department,
  coalesce(d.policy_id, dp.id) policy_id, d.policy_id is null uses_default_policy,
  p.name policy_name, p.version policy_target_version,
  d.enrollment_state, d.enrolled_at, d.created_at,
  s.last_seen_at, s.battery, s.charging, s.network, s.free_storage_mb, s.app_version,
  coalesce(s.is_device_owner,false) is_device_owner, s.location_permission, s.location_enabled,
  s.policy_version, s.policy_state, s.policy_errors, se.name signed_in_name, s.signed_in_at,
  s.lat, s.lng, s.accuracy, s.location_at,
  coalesce(d.enrollment_state='active' and s.last_seen_at > now() - make_interval(mins => st.offline_minutes), false) online,
  (select count(*)::int from public.alerts a where a.device_id=d.id and a.resolved_at is null) open_alerts
from public.devices d
cross join public.settings st
left join public.device_policies dp on dp.is_default
left join public.device_policies p on p.id = coalesce(d.policy_id, dp.id)
left join public.employees e on e.id = d.employee_id
left join public.device_status s on s.device_id = d.id
left join public.employees se on se.id = s.signed_in_employee;
