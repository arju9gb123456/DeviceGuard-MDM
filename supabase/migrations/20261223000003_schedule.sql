-- Runs maintenance every 5 minutes (offline alerts, command expiry, retention)
create extension if not exists pg_cron;
select cron.schedule('deviceguard-maintenance', '*/5 * * * *', 'select public.run_maintenance()');
