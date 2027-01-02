-- Two different organizations compete for the last message across all organizations.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('first_send','dbname=postgres user=postgres');
select dblink_connect('next_send','dbname=postgres user=postgres');
create temporary table cleanup (statement text) on commit drop;
insert into cleanup values
  -- The fixture only reserves. Cancel its unsubmitted sends before removing the organizations.
  ($sql$do $$ begin
    perform public.record_message_result(organization_id,id,'refused',null,'message_refused')
      from public.message_deliveries where organization_id::text like '1641aaaa-0000-4000-8000-00000000001%';
    delete from public.organizations where id::text like '1641aaaa-0000-4000-8000-00000000001%';
    delete from auth.users where id::text like '1641aaaa-0000-4000-8000-00000000000%';
  end $$;$sql$);
select dblink_exec('first_send',statement) from cleanup;
select dblink_exec('first_send',$setup$
do $$
declare
  org uuid;
  actor uuid;
begin
  for n in 1..7 loop
    actor:=('1641aaaa-0000-4000-8000-00000000000'||n)::uuid;
    org:=('1641aaaa-0000-4000-8000-00000000001'||n)::uuid;
    insert into auth.users (id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,
      raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
      values (actor,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',
        'send-race-'||n||'@example.test','',now(),'{}','{"first_name":"Kim","last_name":"Example"}',now(),now());
    insert into public.organizations (id,name,admin_id,unique_code) values (org,'Fixture '||n,actor,'MSGRAC'||n);
    if n>5 then
      insert into public.automation_releases (organization_id) values (org);
      insert into public.message_senders (organization_id,whatsapp_sender) values (org,'Fixture');
      insert into public.photo_cases (id,organization_id,customer_name,attempt_key)
        values (org,org,'Example',gen_random_uuid());
      insert into public.photo_case_tokens (organization_id,case_id,kind,token_hash,expires_at)
        values (org,org,'link',repeat(n::text,64),now()+interval '1 day');
    end if;
  end loop;
end $$;
$setup$);
create function pg_temp.reserve(n int) returns text language sql as $$
  select format($call$select outcome from public.reserve_message_delivery(
    '1641aaaa-0000-4000-8000-00000000001%1$s','1641aaaa-0000-4000-8000-00000000000%1$s',
    '1641aaaa-0000-4000-8000-00000000001%1$s',repeat('%1$s',64),gen_random_uuid(),'whatsapp',1)$call$,n);
$$;
do $race$
declare
  pid2 int;
  result text;
begin
  perform dblink_exec('first_send',$fill$
    begin;
    do $$
    declare
      month_start_berlin timestamptz := date_trunc('month',now(),'Europe/Berlin');
      remaining bigint;
    begin
      -- Even an otherwise empty stack starts with one prior charge. Roll it back with a failed setup.
      insert into public.message_deliveries (organization_id,attempt_key,channel,parts,reserved_micro_usd)
        select '1641aaaa-0000-4000-8000-000000000011',gen_random_uuid(),'whatsapp',1,60000
        where (select coalesce(sum(reserved_micro_usd),0) from public.message_deliveries where created_at>=month_start_berlin)=0
          and not exists (select 1 from app_private.deleted_message_charges where month_start=month_start_berlin);
      select 40000000 - coalesce(sum(reserved_micro_usd),0) -
        coalesce((select reserved_micro_usd from app_private.deleted_message_charges where month_start=month_start_berlin),0)
        into remaining from public.message_deliveries where created_at>=month_start_berlin;
      if remaining<60000 then raise exception 'test stack has no message budget left for the race'; end if;
      -- Spread the filler across five organizations and leave exactly one message.
      insert into public.message_deliveries (organization_id,attempt_key,channel,parts,reserved_micro_usd)
        select ('1641aaaa-0000-4000-8000-00000000001'||(1+n%5))::uuid,gen_random_uuid(),'whatsapp',1,60000
        from generate_series(1,remaining/60000-1) n;
    end $$;
    set local role service_role;
  $fill$);
  perform dblink_exec('next_send','set role service_role');
  select pid into pid2 from dblink('next_send','select pg_backend_pid()') as second(pid integer);
  select outcome into result from dblink('first_send',pg_temp.reserve(6)) as first(outcome text);
  if result is distinct from 'sending' then raise exception 'last reservation was refused'; end if;
  perform dblink_send_query('next_send',pg_temp.reserve(7));
  while cardinality(pg_blocking_pids(pid2))=0 and dblink_is_busy('next_send')=1 loop end loop;
  if cardinality(pg_blocking_pids(pid2))=0 then raise exception 'second reservation did not wait'; end if;
  perform dblink_exec('first_send','commit');
  select outcome into result from dblink_get_result('next_send') as second(outcome text);
  if result is distinct from 'budget_exhausted' then raise exception 'two organizations spent the last money'; end if;
  perform dblink_exec('first_send',$remove$
    begin;
    delete from public.organizations where id='1641aaaa-0000-4000-8000-000000000016';
    set local role service_role;
  $remove$);
  select outcome into result from dblink('first_send',pg_temp.reserve(7)) as second(outcome text);
  perform dblink_exec('first_send','rollback');
  if result is distinct from 'budget_exhausted' then raise exception 'organization deletion freed shared money'; end if;
exception when others then
  -- Discard open transactions before cleaning up anything the winner committed.
  perform dblink_disconnect('next_send'),dblink_disconnect('first_send');
  perform dblink_exec('dbname=postgres user=postgres',statement) from cleanup;
  raise;
end $race$;
select dblink_exec('first_send',statement) from cleanup;
select dblink_disconnect('first_send'),dblink_disconnect('next_send');
rollback;
