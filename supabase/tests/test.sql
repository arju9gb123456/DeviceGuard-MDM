\set ON_ERROR_STOP on
create function pg_temp.fails(q text, want text) returns void language plpgsql as $$
begin execute q; raise exception 'TEST FAIL: should have failed: %', q;
exception when others then if sqlerrm not like '%'||want||'%' then raise exception 'TEST FAIL [%] got: %', q, sqlerrm; end if; end $$;
create temp table v(k text primary key, val text); grant all on v to anon, authenticated;
insert into auth.users(id,email) values ('00000000-0000-0000-0000-000000000001','boss@x.in'),('00000000-0000-0000-0000-000000000002','view@x.in'),('00000000-0000-0000-0000-000000000003','new@x.in');
do $$ begin assert (select array_agg(role order by email) from profiles)=array['pending','pending','pending']; update profiles set role='super_admin' where email='boss@x.in';  end $$;
update settings set work_hours_only=false;
set role authenticated; set request.uid='00000000-0000-0000-0000-000000000001';
select set_user_role('00000000-0000-0000-0000-000000000002','viewer');
select pg_temp.fails($$select set_user_role('00000000-0000-0000-0000-000000000001','viewer')$$,'last_super_admin');
insert into employees(code,name) values ('E01','Ravi'),('E02','Sana');
insert into devices(name,employee_id) select 'Tab 1',id from employees where code='E01';
insert into devices(name) values ('Tab 2');
select set_employee_pin(id,'123456') from employees;
insert into v select 'dev',id from devices where name='Tab 1'; insert into v select 'dev2',id from devices where name='Tab 2';
insert into v select 'code',issue_enrollment_code((select val::uuid from v where k='dev'));
insert into v select 'code2',issue_enrollment_code((select val::uuid from v where k='dev2'));
select set_recovery_pin('rescue-2026');
select pg_temp.fails($$update devices set enrollment_state='active'$$,'permission denied');
select pg_temp.fails($$select * from device_credentials$$,'permission denied');
select pg_temp.fails($$select raise_alert(null,'x','x')$$,'permission denied');
do $$ declare d uuid := (select val::uuid from v where k='dev'); begin
 perform set_app_block(d,'com.game.x',true); perform set_app_block(d,'com.google.android.youtube',false);
 assert (select blocked_apps='{com.game.x}' and allowed_apps='{com.google.android.youtube}' and policy_target_version=3 from device_overview where id=d);
 perform set_app_block(d,'com.google.android.youtube',true); assert (select allowed_apps='{}' and blocked_apps='{com.game.x}' from device_overview where id=d);
 perform set_app_block(d,'com.google.android.youtube',false);
end $$;
select pg_temp.fails($$select set_app_block((select val::uuid from v where k='dev'),'x;y',true)$$,'bad_package');
-- viewer / pending / anon
set request.uid='00000000-0000-0000-0000-000000000002';
do $$ declare n int; begin assert (select count(*) from devices)=2; update devices set name='hack'; get diagnostics n=row_count; assert n=0; end $$;
select pg_temp.fails($$select send_command(array(select id from devices),'lock')$$,'not_allowed');
select pg_temp.fails($$select set_user_role(auth.uid(),'super_admin')$$,'not_allowed');
select pg_temp.fails($$select set_app_block((select val::uuid from v where k='dev'),'a.b',true)$$,'not_allowed');
set request.uid='00000000-0000-0000-0000-000000000003';
do $$ begin assert (select count(*) from devices)=0; assert (select count(*) from device_overview)=0; assert (select count(*) from profiles)=1; end $$;
select pg_temp.fails($$select issue_enrollment_code((select val::uuid from v where k='dev'))$$,'not_allowed');
reset request.uid; set role anon;
select pg_temp.fails($$select * from devices$$,'permission denied');
select pg_temp.fails($$select set_recovery_pin('aaaaaaaaaa')$$,'permission denied');
select pg_temp.fails($$select enroll_device('AAAAA-AAAAA','{}')$$,'invalid_code');
insert into v select 'enr',enroll_device(lower(val),'{"model":"SM-X400"}') from v where k='code';
select pg_temp.fails($$select enroll_device((select val from v where k='code'),'{}')$$,'invalid_code');
insert into v select 'sec',val::jsonb->>'secret' from v where k='enr';
select pg_temp.fails($$select device_sync((select val::uuid from v where k='dev'),'bad','{}')$$,'invalid_credentials');
select pg_temp.fails($$select device_sync((select val::uuid from v where k='dev2'),(select val from v where k='sec'),'{}')$$,'invalid_credentials');
select pg_temp.fails($$select device_sync((select val::uuid from v where k='dev'),null,'{}')$$,'invalid_credentials');
set role authenticated; set request.uid='00000000-0000-0000-0000-000000000001';
do $$ begin assert send_command(array(select id from devices),'lock')=1; end $$;
set role anon; reset request.uid;
insert into v select 'sync',device_sync((select val::uuid from v where k='dev'),(select val from v where k='sec'),
 '{"battery":9,"charging":false,"is_device_owner":true,"location_permission":true,"location_enabled":true,"policy_state":"failed","policy_errors":["x"]}',
 jsonb_build_array(jsonb_build_object('lat',23.25,'lng',77.41,'accuracy',12,'recorded_at',now()-interval '1 hour'),
  jsonb_build_object('lat',23.26,'lng',77.42,'accuracy',9,'recorded_at',now()),jsonb_build_object('lat',999,'lng',1,'recorded_at',now()),
  jsonb_build_object('lat',1,'lng',1,'recorded_at',now()+interval '1 day')),'[{"p":"a.b","n":"App"}]','[]');
do $$ declare j jsonb; begin select val::jsonb into j from v where k='sync';
 assert jsonb_array_length(j->'commands')=1; assert j->'policy'->>'name'='Standard'; assert j->>'assigned_to'='Ravi'; assert j->'policy'->'packages'='["com.game.x"]'::jsonb; assert (j->'policy'->>'version')::int=5; assert j->'recovery'->>'hash' is not null; assert not (j->>'rotate')::boolean; end $$;
insert into v select 'sync2',device_sync((select val::uuid from v where k='dev'),(select val from v where k='sec'),
 '{"battery":50,"location_permission":true,"location_enabled":true,"policy_state":"applied"}','[]',null,
 jsonb_build_array(jsonb_build_object('id',(select val::jsonb->'commands'->0->>'id' from v where k='sync'),'ok',true,'message','ok')));
do $$ declare j jsonb; d uuid:=(select val::uuid from v where k='dev'); s text:=(select val from v where k='sec'); n text; begin
 assert (select jsonb_array_length(val::jsonb->'commands') from v where k='sync2')=0;
 assert device_employee_login(d,s,'e02','123456')->>'error'='not_assigned';
 assert device_employee_login(d,s,'e01','123456')->>'name'='Ravi';
 for i in 1..5 loop assert device_employee_login(d,s,'e01','000000')->>'error'='wrong_login'; end loop;
 assert device_employee_login(d,s,'e01','123456')->>'error'='locked';
 n:=device_rotate_secret(d,s); perform device_sync(d,s,'{}'); perform device_sync(d,n,'{}'); update v set val=n where k='sec';
 begin perform device_sync(d,s,'{}'); raise 'TEST FAIL old secret'; exception when others then assert sqlerrm='invalid_credentials', sqlerrm; end;
 begin for i in 1..40 loop perform device_sync(d,n,'{}'); end loop; raise 'TEST FAIL rate'; exception when others then assert sqlerrm='rate_limited', sqlerrm; end;
end $$;
reset role;
do $$ declare d uuid:=(select val::uuid from v where k='dev'); begin
 assert (select count(*) from device_locations)=2; assert (select lat from device_status where device_id=d)=23.26;
 assert (select status from device_commands)='applied';
 assert (select count(*) from alerts where type='low_battery' and resolved_at is not null)=1;
 assert (select count(*) from alerts where type='policy_failed' and resolved_at is not null)=1;
 update device_status set last_seen_at=now()-interval '3 hours'; update device_commands set status='pending',expires_at=now()-interval '1s';
 perform run_maintenance(); perform run_maintenance();
 assert (select count(*) from alerts where type='offline' and resolved_at is null)=1; assert (select status from device_commands)='expired';
 update settings set work_hours_only=true;
 assert location_allowed('2026-12-23 05:00+00'); assert not location_allowed('2026-12-23 20:00+00'); assert not location_allowed('2026-12-27 05:00+00');
 update device_policies set lock_wifi=true; assert (select version from device_policies)=2;
end $$;
set role authenticated; set request.uid='00000000-0000-0000-0000-000000000001';
do $$ begin assert (select signed_in_name from device_overview where name='Tab 1')='Ravi'; end $$;
update devices set employee_id=null where name='Tab 1';
do $$ begin assert (select signed_in_name from device_overview where name='Tab 1') is null; end $$;
select pg_temp.fails($$select delete_device((select val::uuid from v where k='dev'))$$,'revoke_first');
select revoke_device((select val::uuid from v where k='dev'));
set role anon;
select pg_temp.fails($$select device_sync((select val::uuid from v where k='dev'),(select val from v where k='sec'),'{}')$$,'device_revoked');
reset role;
select 'recovery', salt, hash from recovery_pin;
select action, actor, count(*) from audit_logs group by 1,2 order by 1;
-- areas, push, events, read receipts
truncate net.sent;
update settings set work_hours_only=false, google_maps_key=repeat('k',30);
set role authenticated; set request.uid='00000000-0000-0000-0000-000000000001';
select get_push(true); select test_push();
insert into zones(name,lat,lng,radius_m) values('Office',23.25,77.41,300);
insert into v select 'code3',issue_enrollment_code((select val::uuid from v where k='dev2'));
update devices set zone_id=(select id from zones) where name='Tab 2';
set role anon; reset request.uid;
insert into v select 'enr2',enroll_device(val,'{}') from v where k='code3';
create function pg_temp.s(st jsonb, loc jsonb default '[]', res jsonb default '[]') returns jsonb language sql as $$ select device_sync((val::jsonb->>'device_id')::uuid,val::jsonb->>'secret','{"battery":90,"location_permission":true,"location_enabled":true}'::jsonb||st,loc,null,res) from v where k='enr2' $$;
create function pg_temp.at(lat float8, acc int) returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('lat',lat,'lng',77.41,'accuracy',acc,'recorded_at',clock_timestamp())) $$;
do $$ declare j jsonb; begin j:=pg_temp.s(jsonb_build_object('events',jsonb_build_array(jsonb_build_object('t','boot','at',now()),jsonb_build_object('t','boot','at',now()),jsonb_build_object('t','app_added','d','Game','at',now()))),pg_temp.at(23.2501,10));
 assert (j->'settings'->>'report_minutes')::int=5; assert not j->'settings' ? 'google_maps_key'; end $$;
reset role; do $$ begin assert (select count(*) from device_events)=2; assert not exists(select 1 from alerts where type='left_area'); end $$;
select pg_temp.s('{}',pg_temp.at(23.2535,200)) is null; do $$ begin assert not exists(select 1 from alerts where type='left_area'); end $$; -- 390 m but 200 m error
select pg_temp.s('{}',pg_temp.at(23.26,20)) is null; select pg_temp.s('{}',pg_temp.at(23.261,20)) is null;
do $$ begin assert (select count(*) from alerts where type='left_area' and resolved_at is null)=1; assert (select count(*) from net.sent)=2; assert (select body->>'message' from net.sent order by id desc limit 1) like 'Left "Office", about 1.1 km%', (select body->>'message' from net.sent order by id desc limit 1); end $$;
select pg_temp.s('{}',pg_temp.at(23.25,20)) is null; do $$ begin assert not exists(select 1 from alerts where type='left_area' and resolved_at is null); end $$;
set role authenticated; set request.uid='00000000-0000-0000-0000-000000000001';
select send_command(array(select id from devices where name='Tab 2'),'message','{"text":"hi"}');
reset role;
do $$ declare c jsonb; id text; begin c:=pg_temp.s('{}'); id:=c->'commands'->0->>'id';
 perform pg_temp.s('{}','[]',jsonb_build_array(jsonb_build_object('id',id,'ok',true,'message','Shown'))); perform pg_temp.s('{}','[]',jsonb_build_array(jsonb_build_object('id',id,'ok',true,'message','Read')));
 perform pg_temp.s('{}','[]',jsonb_build_array(jsonb_build_object('id',id,'ok',true,'message','Shown')));
 assert (select result from device_commands dc where dc.id=(c->'commands'->0->>'id')::uuid)='Read'; end $$;
set role authenticated; set request.uid='00000000-0000-0000-0000-000000000002';
select pg_temp.fails($$select get_push()$$,'not_allowed'); select pg_temp.fails($$select * from push_config$$,'permission denied'); select pg_temp.fails($$insert into zones(name,lat,lng,radius_m) values('x',1,1,100)$$,'row-level security');
select pg_temp.fails($$select set_lost((select id from devices where name='Tab 2'),true,'x','6260000000')$$,'not_allowed');
-- live and lost
set request.uid='00000000-0000-0000-0000-000000000001';
select pg_temp.fails($$select set_lost((select id from devices where name='Tab 2'),true,'x','call me')$$,'bad_phone');
reset role; update settings set work_hours_only=true, work_days='{}';
do $$ declare j jsonb; n int:=(select count(*) from device_locations); begin j:=pg_temp.s('{}',pg_temp.at(23.25,5)); assert (select count(*) from device_locations)=n;
 assert not (j->'settings'->>'live')::boolean and j->'settings'->'lost'='null'::jsonb and j->'settings'->'zone'->>'name'='Office'; end $$;
set role authenticated; select set_lost((select id from devices where name='Tab 2'),true,' Call us ','6260000000'); reset role;
do $$ declare j jsonb; n int:=(select count(*) from device_locations); begin perform pg_sleep(0.01); j:=pg_temp.s('{}',pg_temp.at(23.27,5)); assert (select count(*) from device_locations)=n+1, 'lost overrides work hours';
 assert j->'settings'->'lost'->>'phone'='6260000000' and j->'settings'->'lost'->>'message'='Call us' and (j->'settings'->>'live')::boolean; assert (select live_now from device_overview where name='Tab 2'); end $$;
do $$ declare n int:=(select count(*) from net.sent); begin update alerts set created_at=now()-interval '5 minutes' where type='left_area' and resolved_at is null; perform run_maintenance(); assert (select count(*) from net.sent)>=n+1 and exists(select 1 from net.sent where body->>'message' like 'Still outside. Left%'); end $$;
set role authenticated; select set_lost((select id from devices where name='Tab 2'),false); do $$ begin assert (select lost_since is null and lost_phone is null from device_overview where name='Tab 2'); end $$;
reset role; select run_maintenance();
-- power off: rule reaches the tablet, alert opens on shutdown, closes on boot, and an ordered restart is no alert
set role authenticated; update device_policies set block_power_off=true where is_default; reset role;
do $$ declare d uuid:=(select id from devices where name='Tab 2'); j jsonb; begin
 delete from device_commands where device_id=d and type='reboot';
 perform save_events(d, jsonb_build_array(jsonb_build_object('t','shutdown','at',now()+interval '10 seconds')));
 assert exists(select 1 from alerts where device_id=d and type='switched_off' and resolved_at is null), 'shutdown alert';
 perform save_events(d, jsonb_build_array(jsonb_build_object('t','boot','at',now()+interval '40 seconds')));
 assert not exists(select 1 from alerts where device_id=d and type='switched_off' and resolved_at is null), 'boot closes it';
 insert into device_commands(device_id,type,status,created_by,expires_at,finished_at) values (d,'reboot','applied',null,now()+interval '1 day',now()+interval '1 minute');
 perform save_events(d, jsonb_build_array(jsonb_build_object('t','shutdown','at',now()+interval '1 minute')));
 assert not exists(select 1 from alerts where device_id=d and type='switched_off' and resolved_at is null), 'ordered restart';
 delete from device_commands where device_id=d and type='reboot';
 j:=pg_temp.s('{}'); assert (j->'policy'->>'block_power_off')::boolean, 'rule sent'; end $$;
-- handover page
set role authenticated; set request.uid='00000000-0000-0000-0000-000000000001';
insert into v select 'hk', get_handover_key();
set role anon; set request.uid='';
select pg_temp.fails($$select get_handover_key()$$,'permission denied'); select pg_temp.fails($$select * from handovers$$,'permission denied'); select pg_temp.fails($$select * from handover_config$$,'permission denied');
select pg_temp.fails($$select handover_tablets('wrong')$$,'bad_link'); select pg_temp.fails($$select start_handover('wrong','{}')$$,'bad_link'); select pg_temp.fails($$select check_handover_key('x')$$,'permission denied');
do $$ declare k text:=(select val from v where k='hk'); d text; r jsonb; r2 jsonb; b jsonb; n bigint; begin
 d:=handover_tablets(k)->0->>'id';
 b:=jsonb_build_object('device_id',d,'from_name',' Ravi ','to_name','Sana','condition','good','accessories','["charger","cable"]'::jsonb,'battery',80);
 perform pg_temp.fails(format('select start_handover(%L,%L)',k,b||'{"accessories":["gold"]}'),'violates check'); perform pg_temp.fails(format('select start_handover(%L,%L)',k,b||'{"to_name":""}'),'violates check');
 perform pg_temp.fails(format('select start_handover(%L,%L)',k,b||'{"from_phone":"<b>"}'),'violates check');
 r:=start_handover(k,b); r2:=start_handover(k,b);
 perform pg_temp.fails(format('select finish_handover(%L,%L)',r->>'id',r->>'ticket'),'photos_missing');
 insert into storage.objects(bucket_id,name) values ('handovers',(r->>'id')||'/'||(r->>'ticket')||'/1.jpg'),('handovers',(r->>'id')||'/'||(r->>'ticket')||'/2.jpg');
 perform pg_temp.fails(format('insert into storage.objects(bucket_id,name) values (''handovers'',%L)',(r->>'id')||'/'||(r2->>'ticket')||'/3.jpg'),'row-level security');
 perform pg_temp.fails(format('insert into storage.objects(bucket_id,name) values (''handovers'',%L)',(r->>'id')||'/'||(r->>'ticket')||'/7.jpg'),'row-level security');
 perform pg_temp.fails(format('insert into storage.objects(bucket_id,name) values (''other'',%L)',(r->>'id')||'/'||(r->>'ticket')||'/3.jpg'),'row-level security');
 assert (select count(*) from storage.objects)=0, 'anon cannot list photos';
 perform pg_temp.fails(format('select finish_handover(%L,%L)',r->>'id','nope'),'bad_link');
 n:=finish_handover((r->>'id')::uuid,r->>'ticket'); assert n is not null;
 perform pg_temp.fails(format('select finish_handover(%L,%L)',r->>'id',r->>'ticket'),'bad_link');
 perform pg_temp.fails(format('insert into storage.objects(bucket_id,name) values (''handovers'',%L)',(r->>'id')||'/'||(r->>'ticket')||'/4.jpg'),'row-level security'); end $$;
set role authenticated; set request.uid='00000000-0000-0000-0000-000000000003';
do $$ begin assert (select count(*) from handovers)=0 and (select count(*) from storage.objects)=0, 'pending user sees nothing'; end $$;
set request.uid='00000000-0000-0000-0000-000000000002';
do $$ begin assert (select from_name='Ravi' and array_length(photos,1)=2 from handovers where status='done'); assert (select count(*) from storage.objects)=2; end $$;
select pg_temp.fails($$select get_handover_key()$$,'not_allowed'); select pg_temp.fails($$update handovers set to_name='xx'$$,'permission denied');
do $$ declare n int; begin delete from handovers; get diagnostics n=row_count; assert n=0, 'viewer cannot delete'; end $$;
set request.uid='00000000-0000-0000-0000-000000000001';
do $$ begin assert get_handover_key(true) <> (select val from v where k='hk'); end $$;
reset role;
\echo ALL TESTS PASSED
