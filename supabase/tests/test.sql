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
 '{"wifi_mac":"a4:75:b9:10:2c:0f","wifi_mac_used":"nonsense","battery":9,"charging":false,"is_device_owner":true,"location_permission":true,"location_enabled":true,"policy_state":"failed","policy_errors":["x"]}',
 jsonb_build_array(jsonb_build_object('lat',23.25,'lng',77.41,'accuracy',12,'recorded_at',now()-interval '1 hour'),
  jsonb_build_object('lat',23.26,'lng',77.42,'accuracy',9,'recorded_at',now()),jsonb_build_object('lat',999,'lng',1,'recorded_at',now()),
  jsonb_build_object('lat',1,'lng',1,'recorded_at',now()+interval '1 day')),'[{"p":"a.b","n":"App"}]','[]');
reset role; do $$ begin assert (select wifi_mac='A4:75:B9:10:2C:0F' and wifi_mac_used is null from device_status where device_id=(select val::uuid from v where k='dev')), 'mac'; end $$; set role anon;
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
-- handover page: ID and PIN, only the own tablet, nothing left out, then the tablet moves to the taker
set role authenticated; set request.uid='00000000-0000-0000-0000-000000000001';
insert into devices(name) values ('Shift A'),('Shift B');
do $$ declare r jsonb; begin
 r:=import_employees('[{"code":"h01","name":"Hari","pin":"111111","tablet":"shift a","phone":"9000000001"},{"code":"H02","name":"Gita","pin":"222222","tablet":"Shift B; shift a"},{"code":"H07","name":"Outsider","pin":"777777"},{"code":"H03","name":"Bad","pin":"12"},{"code":"H04","name":"","pin":"123456"},{"code":"H05","name":"X","pin":"123456","tablet":"Tab 99"},{"code":"H06","name":"NoPin"}]');
 assert (r->>'ok')::int=3 and jsonb_array_length(r->'bad')=4, r::text; assert not exists(select 1 from employees where code in ('H03','H05','H06'));
 r:=import_employees('[{"code":"H02","name":"Gita Rao"}]'); assert (r->>'ok')::int=1 and (select name from employees where code='H02')='Gita Rao';
 assert (select count(*) from employees_with_pin())>=2;
 assert (select staff='{"Gita Rao",Hari}' and employee_name='Hari' from device_overview where name='Shift A') and (select employee_name='Gita Rao' from device_overview where name='Shift B'), 'first person has it, the second only joins'; end $$;
set role anon; set request.uid='';
select pg_temp.fails($$select * from handovers$$,'permission denied'); select pg_temp.fails($$select * from handover_sessions$$,'permission denied'); select pg_temp.fails($$select * from handover_today$$,'permission denied'); select pg_temp.fails($$select handover_employee('x')$$,'permission denied'); select pg_temp.fails($$select check_handovers()$$,'permission denied'); select pg_temp.fails($$select import_employees('[]')$$,'permission denied');
select pg_temp.fails($$select handover_me('wrong')$$,'signed_out'); select pg_temp.fails($$select start_handover('wrong','{}')$$,'signed_out');
do $$ declare t text; t2 text; m jsonb; r jsonb; r2 jsonb; b jsonb; n bigint; g text; x text; i int; begin
 assert handover_login('H01','999999')->>'error'='wrong_login' and handover_login('ZZZ','1')->>'error'='wrong_login';
 t:=handover_login(' h01 ','111111')->>'token'; m:=handover_me(t);
 assert m->>'name'='Hari' and jsonb_array_length(m->'tablets')=1 and m->'tablets'->0->>'name'='Shift A', m::text; assert m::text not like '%222222%';
 g:=(select p->>'id' from jsonb_array_elements(m->'tablets'->0->'people') p where p->>'code'='H02'); assert g is not null and jsonb_array_length(m->'tablets'->0->'people')=1 and (m->'tablets'->0->>'mine')::boolean, 'only people on this tablet';
 b:=jsonb_build_object('device_id',m->'tablets'->0->>'id','to',g,'to_phone','9000000002','condition','good','accessories','{"charger":true,"cable":false,"cover":true,"pen":false}'::jsonb,'battery',80,'remarks','ok','spots','[{"lat":23.2685,"lng":77.3072,"acc":12,"at":"x"},{"lat":23.2686,"lng":77.3072,"acc":15},{"lat":23.2685,"lng":77.3073,"acc":20}]'::jsonb);
 foreach x in array array['to','to_phone','condition','accessories','battery','remarks','spots'] loop perform pg_temp.fails(format('select start_handover(%L,%L)',t,b-x),'missing_'); end loop;
 perform pg_temp.fails(format('select start_handover(%L,%L)',t,b||'{"accessories":{"charger":true}}'),'missing_accessories'); perform pg_temp.fails(format('select start_handover(%L,%L)',t,b||'{"battery":101}'),'violates check');
 perform pg_temp.fails(format('select start_handover(%L,%L)',t,b||'{"spots":[{"lat":1,"lng":2,"acc":3}]}'),'missing_spots'); perform pg_temp.fails(format('select start_handover(%L,%L)',t,b||'{"spots":[{"lat":1,"lng":2,"acc":3},{"lat":91,"lng":2,"acc":3},{"lat":1,"lng":2,"acc":3}]}'),'missing_spots');
 perform pg_temp.fails(format('select start_handover(%L,%L)',t,b||jsonb_build_object('device_id',gen_random_uuid())),'not_your_tablet');
 t2:=handover_login('H02','222222')->>'token'; assert jsonb_array_length(handover_me(t2)->'tablets')=2 and handover_me(t2)->'tablets'->0->>'holder'='Hari' and not (handover_me(t2)->'tablets'->0->>'mine')::boolean;
 x:=handover_login('H07','777777')->>'token'; assert handover_me(x)->'tablets'='[]'; perform pg_temp.fails(format('select start_handover(%L,%L)',x,b),'not_your_tablet');
 r:=start_handover(t,b); r2:=start_handover(t,b);
 insert into storage.objects(bucket_id,name) select 'handovers',(r->>'id')||'/'||(r->>'ticket')||'/'||k||'.jpg' from unnest(array[1,2,4]) k;
 perform pg_temp.fails(format('select finish_handover(%L,%L)',r->>'id',r->>'ticket'),'photos_missing');
 perform pg_temp.fails(format('insert into storage.objects(bucket_id,name) values (''handovers'',%L)',(r->>'id')||'/'||(r2->>'ticket')||'/3.jpg'),'row-level security');
 perform pg_temp.fails(format('insert into storage.objects(bucket_id,name) values (''handovers'',%L)',(r->>'id')||'/'||(r->>'ticket')||'/7.jpg'),'row-level security');
 insert into storage.objects(bucket_id,name) values ('handovers',(r->>'id')||'/'||(r->>'ticket')||'/3.jpg'); assert (select count(*) from storage.objects)=0, 'anon cannot list photos';
 perform pg_temp.fails(format('select finish_handover(%L,%L)',r->>'id','nope'),'bad_link');
 -- the taker confirms with their own PIN; the giver's PIN does not do
 perform pg_temp.fails(format('select finish_handover(%L,%L)',r->>'id',r->>'ticket'),'not_accepted'); perform pg_temp.fails(format('select accept_handover(%L,%L,%L)',r->>'id','nope','222222'),'bad_link');
 assert m->'tablets'->0->'people'->0->>'pin'='true' and accept_handover((r->>'id')::uuid,r->>'ticket','111111')->>'error'='wrong_pin' and accept_handover((r->>'id')::uuid,r->>'ticket',null)->>'error'='wrong_pin'; perform pg_temp.fails(format('select finish_handover(%L,%L)',r->>'id',r->>'ticket'),'not_accepted');
 assert (accept_handover((r->>'id')::uuid,r->>'ticket','222222')->>'ok')::boolean and (accept_handover((r2->>'id')::uuid,r2->>'ticket','222222')->>'ok')::boolean;
 n:=finish_handover((r->>'id')::uuid,r->>'ticket'); assert n is not null; assert finish_handover((r->>'id')::uuid,r->>'ticket')=n, 'sending twice gives the same entry';
 perform pg_temp.fails(format('insert into storage.objects(bucket_id,name) values (''handovers'',%L)',(r->>'id')||'/'||(r->>'ticket')||'/5.jpg'),'row-level security');
 assert handover_me(t)->'tablets'->0->>'holder'='Gita Rao' and (handover_me(t2)->'tablets'->0->>'mine')::boolean, 'the taker has it, both still see it';
 insert into storage.objects(bucket_id,name) select 'handovers',(r2->>'id')||'/'||(r2->>'ticket')||'/'||k||'.jpg' from generate_series(1,3) k; perform pg_temp.fails(format('select finish_handover(%L,%L)',r2->>'id',r2->>'ticket'),'holder_changed');
 r:=start_handover(t2,b||jsonb_build_object('to',(select p->>'id' from jsonb_array_elements(handover_me(t2)->'tablets'->0->'people') p where p->>'code'='H01')));
 for i in 1..4 loop assert accept_handover((r->>'id')::uuid,r->>'ticket','999999')->>'error'='wrong_pin'; end loop; assert accept_handover((r->>'id')::uuid,r->>'ticket','999999')->>'error'='locked' and accept_handover((r->>'id')::uuid,r->>'ticket','111111')->>'error'='locked', 'five wrong ones lock'; insert into v values('lock','1');
 perform handover_logout(t); perform pg_temp.fails(format('select handover_me(%L)',t),'signed_out');
assert handover_login('H01','111111')->>'error'='locked'; insert into v values('t2',t2); end $$;
set role authenticated; set request.uid='00000000-0000-0000-0000-000000000003';
do $$ begin assert (select count(*) from handovers)=0 and (select count(*) from storage.objects)=0 and (select count(*) from handover_today)=0, 'pending user sees nothing'; end $$; select pg_temp.fails($$select import_employees('[]')$$,'not_allowed');
set request.uid='00000000-0000-0000-0000-000000000002';
do $$ declare n int; begin assert (select from_name='Hari' and to_code='H02' and to_phone='9000000002' and accessories='{charger,cover}' and array_length(photos,1)=4 and jsonb_array_length(spots)=3 and spots->0->>'acc'='12' from handovers where status='done'); assert (select no is not null from handover_today where tablet='Shift A'); delete from handovers; get diagnostics n=row_count; assert n=0, 'viewer cannot delete'; end $$;
set request.uid='00000000-0000-0000-0000-000000000001'; select set_employee_pin((select id from employees where code='H02'),'333333');
reset role; select pg_temp.fails(format('select handover_me(%L)',(select val from v where k='t2')),'signed_out');
-- missing entries: not on the day of allotment, once per day, one push for all, closed by an entry
update settings set work_days='{1,2,3,4,5,6,7}', handover_by='00:00'; insert into push_config(topic,types) values ('deviceguard-x','{handover_missing}') on conflict (id) do update set types='{handover_missing}';
delete from handovers; update devices set employee_id=(select id from employees where code='H02') where name='Shift A'; delete from net.sent; select check_handovers();
do $$ begin assert (select count(*) from handover_misses)=0, 'allotted today'; end $$;
update tablet_staff set added_at=now()-interval '2 days'; update devices set employee_id=null where name='Shift B'; select check_handovers(); select check_handovers();
do $$ declare k int:=(select count(*) from handover_today); begin assert k>0 and (select count(*) from handover_misses)=k, k::text; assert (select count(*) from alerts where type='handover_missing' and resolved_at is null)=k; assert (select count(*) from net.sent)=1, 'one push'; assert (select message from alerts a join devices d on d.id=a.device_id where d.name='Shift A' and type='handover_missing')='No handover today. Gita Rao has the tablet.' and (select m.employee_id is null from handover_misses m join devices d on d.id=m.device_id where d.name='Shift B'); end $$;
update alerts set created_at=now()-interval '2 days' where type='handover_missing'; update settings set handover_daily=false; select check_handovers();
do $$ begin assert not exists(select 1 from alerts where type='handover_missing' and resolved_at is null), 'closed the next day'; end $$;
-- people on a tablet: set from either side, the holder leaves with their place, viewers cannot change it
set role authenticated; set request.uid='00000000-0000-0000-0000-000000000001';
do $$ declare a uuid:=(select id from devices where name='Shift A'); b uuid:=(select id from devices where name='Shift B'); h1 uuid:=(select id from employees where code='H01'); h2 uuid:=(select id from employees where code='H02'); h7 uuid:=(select id from employees where code='H07'); begin
 perform set_tablet_staff(a, array[h1,h7]); assert (select staff='{Hari,Outsider}' and employee_id is null from device_overview where id=a), 'holder removed';
 perform set_employee_tablets(h7, array[a,b]); assert (select count(*) from tablet_staff where employee_id=h7)=2;
 perform set_employee_tablets(h7, '{}'); assert not exists(select 1 from tablet_staff where employee_id=h7) ; perform set_tablet_staff(b,'{}'); assert (select staff='{}' from device_overview where id=b);
 perform set_employee_tablets(h7, array[b]); assert (select employee_id=h7 from devices where id=b), 'a single person has it';
 update devices set employee_id=h2 where id=b; assert (select count(*) from tablet_staff where device_id=b)=2; delete from employees where id=h2; assert (select employee_id is null from devices where id=b) and (select count(*) from tablet_staff where device_id=b)=1; end $$;
select pg_temp.fails($$delete from tablet_staff$$,'permission denied');
set request.uid='00000000-0000-0000-0000-000000000002'; select pg_temp.fails($$select set_tablet_staff(gen_random_uuid(),'{}')$$,'not_allowed'); select pg_temp.fails($$select set_employee_tablets(gen_random_uuid(),'{}')$$,'not_allowed');
reset role;
delete from zones; do $$ declare near jsonb:='[{"lat":23.2685,"lng":77.3072,"acc":12},{"lat":23.2700,"lng":77.3072,"acc":12},{"lat":23.2685,"lng":77.3072,"acc":12}]'; begin
 assert spots_place(near) is null; insert into zones(name,lat,lng,radius_m) values ('Campus',23.2685,77.3072,300),('City',23.2685,77.3072,20000);
 assert spots_place(near)='Campus' and spots_place(near||'[{"lat":23.2800,"lng":77.3072,"acc":12}]')='City' and spots_place(near||'[{"lat":24,"lng":77.3072,"acc":5000}]')='', 'every photo counts'; end $$;
-- always live, short answers, and the place without history
do $$ declare d uuid; sec text := 'live-secret'; r jsonb; r2 jsonb; n int; st text := '{"battery":50,"charging":false,"is_device_owner":true,"location_permission":true,"location_enabled":true,"policy_state":"applied","policy_errors":[]'; begin
 update settings set work_hours_only=false, location_enabled=true; delete from zones;
 insert into devices(name,enrollment_state) values ('Live one','active') returning id into d; insert into device_status(device_id) values (d) on conflict do nothing;
 insert into device_credentials(device_id,secret_hash) values (d, sha(sec));
 r := device_sync(d,sec,(st||'}')::jsonb); assert not (r->'settings'->>'steady')::boolean and not (r->'settings'->>'live')::boolean and r ? 'policy' and r ? 'commands' and length(r->>'have')=32, r::text;
 r2 := device_sync(d,sec,(st||',"have":"'||(r->>'have')||'"}')::jsonb); assert (r2->>'same')::boolean and not r2 ? 'policy' and r2 ? 'commands' and r2 ? 'rotate' and r2 ? 'server_time', r2::text;
 update settings set always_live=true; r2 := device_sync(d,sec,(st||',"have":"'||(r->>'have')||'"}')::jsonb);
 assert not r2 ? 'same' and (r2->'settings'->>'steady')::boolean and not (r2->'settings'->>'live')::boolean and not (r2->'settings'->>'urgent')::boolean, 'old apps are not sped up'; assert (select live_now and not urgent from device_overview where id=d);
 select count(*) into n from device_locations where device_id=d;
 perform device_sync(d,sec,(st||',"here":{"lat":23.27,"lng":77.31,"accuracy":9,"at":"'||now()||'"}}')::jsonb);
 assert (select lat=23.27 and location_at=now() from device_status where device_id=d) and (select count(*) from device_locations where device_id=d)=n, 'place without history';
 perform device_sync(d,sec,(st||'}')::jsonb, jsonb_build_array(jsonb_build_object('lat',1,'lng',1,'accuracy',5,'recorded_at',now()-interval '5 minutes'))); assert (select lat=23.27 from device_status where device_id=d), 'an older point does not move it back';
 perform device_sync(d,sec,(st||',"here":{"lat":999,"lng":1,"at":"'||now()+interval '1 minute'||'"}}')::jsonb); assert (select lat=23.27 from device_status where device_id=d); 
 update settings set location_enabled=false; perform device_sync(d,sec,(st||',"here":{"lat":20,"lng":70,"accuracy":9,"at":"'||now()+interval '1 minute'||'"}}')::jsonb); assert (select lat=23.27 from device_status where device_id=d), 'location switched off'; end $$;
\echo ALL TESTS PASSED
