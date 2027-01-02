-- Tier 2. A new link under the same key can never take a second reservation.
begin;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('16410000-0000-4000-8000-00000000000'||n)::uuid,'00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','message-'||n||'@example.test','',now(),'{}',
  '{"first_name":"Kim","last_name":"Example"}',now(),now() from generate_series(1,4) n;

insert into public.organizations (id,name,admin_id,unique_code) values
('16410000-0000-4000-8000-000000000010','Fixture A','16410000-0000-4000-8000-000000000001','MSGSQLA'),
('16410000-0000-4000-8000-000000000011','Fixture B','16410000-0000-4000-8000-000000000004','MSGSQLB');
insert into public.organization_members (organization_id,user_id,role) values
('16410000-0000-4000-8000-000000000010','16410000-0000-4000-8000-000000000002','buero'),
('16410000-0000-4000-8000-000000000010','16410000-0000-4000-8000-000000000003','employee');

do $$
declare
  org constant uuid := '16410000-0000-4000-8000-000000000010';
  other_org constant uuid := '16410000-0000-4000-8000-000000000011';
  actor constant uuid := '16410000-0000-4000-8000-000000000002';
  employee constant uuid := '16410000-0000-4000-8000-000000000003';
  customer uuid := gen_random_uuid();
  other_case uuid := gen_random_uuid();
  attempt uuid := gen_random_uuid();
  link text := repeat('a',64);
  month_start timestamptz := date_trunc('month',clock_timestamp(),'Europe/Berlin');
  booked record;
  replay record;
  refused uuid;
  late uuid;
  invalid text;
begin
  insert into public.photo_cases (id,organization_id,customer_name,attempt_key)
    values (customer,org,'Example',gen_random_uuid()),(other_case,other_org,'Example',gen_random_uuid());
  insert into public.photo_case_tokens (case_id,organization_id,kind,token_hash,expires_at)
    values (customer,org,'link',link,now()+interval '1 day'),
      (other_case,other_org,'link',repeat('b',64),now()+interval '1 day');
  begin
    perform public.reserve_message_delivery(org,actor,customer,link,attempt,'sms',2);
    raise exception 'unreleased organization reserved';
  exception when raise_exception then if sqlerrm <> 'automation_not_released' then raise; end if;
  end;
  insert into public.automation_releases (organization_id) values (org),(other_org);
  if (select outcome from public.reserve_message_delivery(org,actor,customer,link,attempt,'sms',2))
    is distinct from 'sender_missing' then raise exception 'no sender must mean off'; end if;
  foreach invalid in array array['123',' ', '12345678901X','A-B','Ä'] loop
    begin
      insert into public.message_senders (organization_id,sms_sender) values (org,invalid);
      raise exception 'invalid SMS sender accepted';
    exception when check_violation then null;
    end;
  end loop;
  insert into public.message_senders (organization_id,sms_sender,whatsapp_sender) values (org,'Fixture 1','Fixture');
  begin
    perform public.reserve_message_delivery(org,employee,customer,link,attempt,'sms',2);
    raise exception 'employee reserved';
  exception when raise_exception then if sqlerrm <> 'not_authorized' then raise; end if;
  end;
  begin
    perform public.reserve_message_delivery(org,actor,other_case,repeat('b',64),attempt,'sms',2);
    raise exception 'foreign case reserved';
  exception when raise_exception then if sqlerrm <> 'photo_link_invalid' then raise; end if;
  end;
  if (select outcome from public.reserve_message_delivery(org,actor,customer,link,attempt,'other',1))
    is distinct from 'price_unknown' then raise exception 'unknown price reserved'; end if;

  -- Two sides of Berlin midnight. The older reservation would exhaust the budget in UTC.
  insert into public.message_deliveries (organization_id,attempt_key,channel,parts,reserved_micro_usd,created_at)
    values (org,gen_random_uuid(),'sms',71,7952000,month_start-interval '1 microsecond'),
      (org,gen_random_uuid(),'sms',69,7728000,month_start);
  select * into booked from public.reserve_message_delivery(org,actor,customer,link,attempt,'sms',2);
  if booked.sender is distinct from 'Fixture 1' or booked.outcome is distinct from 'sending'
    or (select reserved_micro_usd from public.message_deliveries where id=booked.delivery_id) is distinct from 224000
    then raise exception 'first send must bill two parts in the Berlin month'; end if;
  select * into replay from public.reserve_message_delivery(org,actor,customer,link,attempt,'sms',2);
  if replay.sender is not null or replay.delivery_id is distinct from booked.delivery_id
    or replay.outcome is distinct from 'sending' then raise exception 'a pending replay may not send'; end if;
  if (select outcome from public.reserve_message_delivery(org,actor,customer,link,gen_random_uuid(),'whatsapp',1))
    is distinct from 'budget_exhausted' then raise exception 'monthly limit ignored the first Berlin instant'; end if;
  perform public.record_message_result(org,booked.delivery_id,'refused',null,'message_refused');
  if (select reserved_micro_usd from public.message_deliveries where id=booked.delivery_id) is distinct from 0
    then raise exception 'a sure refusal must free the reservation'; end if;
  select delivery_id into refused from public.reserve_message_delivery(org,actor,customer,link,gen_random_uuid(),'sms',1);
  perform public.record_message_result(org,refused,'failed','simulated-failure','delivery_failed');
  perform public.record_message_result(org,refused,'refused',null,'message_refused');
  if not exists (select 1 from public.message_deliveries where id=refused and state='failed'
    and reserved_micro_usd=112000) then raise exception 'a failure after acceptance must stay charged'; end if;
  select delivery_id into late from public.reserve_message_delivery(org,actor,customer,link,gen_random_uuid(),'whatsapp',1);
  perform public.record_message_result(org,late,'sent','simulated-late',null);
  if (select outcome from public.reserve_message_delivery(org,actor,customer,link,gen_random_uuid(),'whatsapp',1))
    is distinct from 'case_limit' then raise exception 'fourth send in a day was allowed'; end if;
  update public.message_deliveries set updated_at=clock_timestamp()-interval '2 minutes' where id=late;
  perform app_private.advance_message_deliveries(org);
  perform public.record_message_result(org,late,'failed','simulated-late','delivery_failed');
  if not exists (select 1 from public.message_deliveries where id=late and state='delivered' and reserved_micro_usd=60000)
    then raise exception 'a late report reversed delivery'; end if;

  update public.message_deliveries set created_at=clock_timestamp()-interval '25 hours' where id=booked.delivery_id;
  attempt:=gen_random_uuid();
  select * into booked from public.reserve_message_delivery(org,actor,customer,link,attempt,'whatsapp',1);
  update public.message_deliveries set updated_at=clock_timestamp()-interval '16 minutes' where id=booked.delivery_id;
  perform app_private.advance_message_deliveries(org);
  select * into replay from public.reserve_message_delivery(org,actor,customer,link,attempt,'whatsapp',1);
  if replay.sender is not null or replay.outcome is distinct from 'unknown' or replay.delivery_id is distinct from booked.delivery_id
    then raise exception 'a crash must end as unknown and never send twice'; end if;
  delete from public.photo_cases where id=customer;
  if not exists (select 1 from public.message_deliveries where id=booked.delivery_id and case_id is null
    and state='unknown' and reserved_micro_usd=60000) then raise exception 'case deletion lost a charge'; end if;
  if has_any_column_privilege('authenticated','public.message_senders','SELECT,INSERT,UPDATE')
    or has_any_column_privilege('anon','public.message_deliveries','SELECT')
    or (select array_agg(column_name::text order by column_name) from information_schema.column_privileges
        where table_schema='public' and table_name='message_deliveries' and grantee='authenticated')
      is distinct from array['case_id','id','organization_id','state']
    then raise exception 'only delivery ids and state may reach the office'; end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub','16410000-0000-4000-8000-000000000003',true);
do $$ begin
  if exists (select id from public.message_deliveries) then raise exception 'employee read delivery signals'; end if;
end $$;
select set_config('request.jwt.claim.sub','16410000-0000-4000-8000-000000000002',true);
do $$ begin
  if not exists (select id from public.message_deliveries where state='unknown') then raise exception 'office lost signals'; end if;
end $$;
reset role;
delete from public.automation_releases where organization_id='16410000-0000-4000-8000-000000000010';
set local role authenticated;
do $$ begin
  if exists (select id from public.message_deliveries) then raise exception 'signals survived release withdrawal'; end if;
end $$;
rollback;
