-- The owner's login opens on one Mac only (migration 275). Prints pass or FAIL per line.
-- psql -v ON_ERROR_STOP=1 -f owner_one_mac_test.sql, on a throwaway database. Rolls back.
BEGIN;
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000a1','dev@x.test'),('00000000-0000-0000-0000-0000000000a2','sup@x.test');
select provision_admin('00000000-0000-0000-0000-0000000000a1','dev@x.test','Dev',true); select provision_admin('00000000-0000-0000-0000-0000000000a2','sup@x.test','Sup',true);
select set_console_owner('00000000-0000-0000-0000-0000000000a1');
insert into auth.sessions(id,user_id) values ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1'),('00000000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-0000000000a1'),('00000000-0000-0000-0000-0000000000b3','00000000-0000-0000-0000-0000000000a2');
create function pg_temp.t(label text, sub text, ses text, aal text, want bool) returns text language plpgsql as $$ declare g bool; begin
 perform set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object('sub','00000000-0000-0000-0000-0000000000'||sub,'session_id','00000000-0000-0000-0000-0000000000'||ses,'aal',aal,'role','authenticated'))::text,false);
 g := is_admin(); return case when g=want then 'pass  ' else 'FAIL  ' end||label; end $$;
select pg_temp.t('no Mac yet: password only is refused','a1','b1','aal1',false);
select pg_temp.t('no Mac yet: with the code, as before','a1','b1','aal2',true);
insert into owner_devices(user_id,credential_id,public_key,name) values ('00000000-0000-0000-0000-0000000000a1','c','k','Mac');
insert into owner_unlocks values ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1',now(),now()+interval '1 hour');
select pg_temp.t('Mac registered: the opened sign-in works','a1','b1','aal1',true);
select pg_temp.t('Mac registered: password AND code elsewhere is refused','a1','b2','aal2',false);
select pg_temp.t('Claude inside the database still reads','a1',null,'aal2',true);
select pg_temp.t('another super admin is not affected','a2','b3','aal1',true);
select pg_temp.t('another admin using the opened sign-in is refused','a2','b1','aal2',false);
update owner_unlocks set expires_at=now()-interval '1 second';
select pg_temp.t('after 12 hours it is shut again','a1','b1','aal2',false);
select case when owner_door('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1')@>'{"mac":true,"open":false,"opened_at":null}' then 'pass  ' else 'FAIL  ' end||'the server sees the same';
select case when has_table_privilege(r,'owner_'||x,p) then 'FAIL  ' else 'pass  ' end||r||' cannot '||p||' owner_'||x from unnest(array['anon','authenticated','mcp_reader']) r, unnest(array['devices','unlocks','challenges']) x, unnest(array['SELECT','INSERT']) p;
select case when has_function_privilege('authenticated','owner_door(uuid,uuid)','execute') then 'FAIL  ' else 'pass  ' end||'nobody signed in can ask about the door';
delete from owner_devices; select case when exists(select 1 from owner_unlocks) then 'FAIL  ' else 'pass  ' end||'forgetting the Mac closes everything it opened';
ROLLBACK;
