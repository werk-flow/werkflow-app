-- Every guard asks one predicate whether the actor is an effective member
-- (werk-flow/werkflow-planning#813, migration
-- 20271209090000_check_every_member_through_one_effective_access_predicate.sql).
-- A suspended Büro member keeps their membership row and its role;
-- the write functions the Server Actions call refuse them, and refuse an
-- active member who names another organization, and write nothing.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('e8130000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'effective-member-owner@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('e8130000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'effective-member-suspended-office@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('e8130000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'effective-member-office@example.test', '', now(), '{}',
 '{"first_name":"Anna","last_name":"Schmidt"}', now(), now()),
('e8130000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'effective-member-employee@example.test', '', now(), '{}',
 '{"first_name":"Lukas","last_name":"Weber"}', now(), now()),
('e8130000-0000-4000-8000-000000000006', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'effective-member-other-owner@example.test', '', now(), '{}',
 '{"first_name":"Sabine","last_name":"Wagner"}', now(), now()),
('e8130000-0000-4000-8000-000000000007', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'effective-member-scheduled-office@example.test', '', now(), '{}',
 '{"first_name":"Jonas","last_name":"Becker"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('e8130000-0000-4000-8000-000000000010', 'Haustechnik Effektiv',
 'e8130000-0000-4000-8000-000000000001', 'EFFMEMA'),
('e8130000-0000-4000-8000-000000000011', 'Haustechnik Fremd',
 'e8130000-0000-4000-8000-000000000006', 'EFFMEMB');
insert into public.organization_members (organization_id, user_id, role) values
('e8130000-0000-4000-8000-000000000010', 'e8130000-0000-4000-8000-000000000003', 'buero'),
('e8130000-0000-4000-8000-000000000010', 'e8130000-0000-4000-8000-000000000004', 'buero'),
('e8130000-0000-4000-8000-000000000010', 'e8130000-0000-4000-8000-000000000005', 'employee'),
('e8130000-0000-4000-8000-000000000010', 'e8130000-0000-4000-8000-000000000007', 'buero');

-- One Büro member is suspended and keeps the membership row and its role.
insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
select record.organization_id, record.id, 'suspended', now()
from public.employee_records record
where record.organization_id = 'e8130000-0000-4000-8000-000000000010'
  and record.user_id = 'e8130000-0000-4000-8000-000000000003';

-- Another Büro member's suspension was scheduled for a moment after this
-- transaction began and before the checks below: it is due when they run,
-- although now(), the transaction's start, lies before it.
insert into public.personnel_access_lifecycles (
  organization_id, employee_record_id, state, state_effective_at, scheduled_state, scheduled_for
)
select record.organization_id, record.id, 'active', now() - interval '1 day', 'suspended',
  now() + (clock_timestamp() - now()) / 2
from public.employee_records record
where record.organization_id = 'e8130000-0000-4000-8000-000000000010'
  and record.user_id = 'e8130000-0000-4000-8000-000000000007';

-- Runs one statement and requires the named refusal.
create function pg_temp.expect_refusal(p_label text, p_statement text, p_refusal text) returns void
language plpgsql as $$
begin
  begin
    execute p_statement;
  exception when others then
    if sqlerrm is distinct from p_refusal then
      raise exception '% refused with % instead of %', p_label, sqlerrm, p_refusal;
    end if;
    return;
  end;
  raise exception '% was not refused', p_label;
end;
$$;
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role;

do $$
begin
  if (select count(*) from public.personnel_access_lifecycles lifecycle
      where lifecycle.organization_id = 'e8130000-0000-4000-8000-000000000010' and lifecycle.state = 'suspended') <> 1
  then
    raise exception 'the fixture suspends one member';
  end if;
  if app_private.effective_member_role('e8130000-0000-4000-8000-000000000010', 'e8130000-0000-4000-8000-000000000001')
      is distinct from 'admin'
    or app_private.effective_member_role('e8130000-0000-4000-8000-000000000010', 'e8130000-0000-4000-8000-000000000004')
      is distinct from 'buero'
    or app_private.effective_member_role('e8130000-0000-4000-8000-000000000010', 'e8130000-0000-4000-8000-000000000005')
      is distinct from 'employee'
  then
    raise exception 'the predicate does not name an active member''s role';
  end if;
  if app_private.effective_member_role('e8130000-0000-4000-8000-000000000010', 'e8130000-0000-4000-8000-000000000003')
      is not null
  then
    raise exception 'the predicate names a suspended member''s role';
  end if;
  if not exists (
    select 1 from public.personnel_access_lifecycles lifecycle
    join public.employee_records record on record.id = lifecycle.employee_record_id
    where record.organization_id = 'e8130000-0000-4000-8000-000000000010'
      and record.user_id = 'e8130000-0000-4000-8000-000000000007'
      and lifecycle.scheduled_for > now() and lifecycle.scheduled_for <= clock_timestamp()
  ) then
    raise exception 'the fixture''s scheduled suspension is not due between the transaction start and now';
  end if;
  if app_private.effective_member_role('e8130000-0000-4000-8000-000000000010', 'e8130000-0000-4000-8000-000000000007')
      is not null
  then
    raise exception 'the predicate names the role of a member whose suspension fell due during the transaction';
  end if;
  if app_private.effective_member_role('e8130000-0000-4000-8000-000000000011', 'e8130000-0000-4000-8000-000000000004')
      is not null
  then
    raise exception 'the predicate names a role in an organization the person is no member of';
  end if;
end $$;

-- An owner-run guard (lock_qualification_actor, behind create_team).
select pg_temp.expect_refusal('a suspended Büro member creating a team',
  $sql$select public.create_team('e8130000-0000-4000-8000-000000000003',
    'e8130000-0000-4000-8000-000000000010', 'K10 Team gesperrt', null)$sql$, 'not_authorized');
select pg_temp.expect_refusal('a Büro member whose suspension fell due creating a team',
  $sql$select public.create_team('e8130000-0000-4000-8000-000000000007',
    'e8130000-0000-4000-8000-000000000010', 'K10 Team fällig', null)$sql$, 'not_authorized');
select pg_temp.expect_refusal('a Büro member creating a team in another organization',
  $sql$select public.create_team('e8130000-0000-4000-8000-000000000004',
    'e8130000-0000-4000-8000-000000000011', 'K10 Team fremd', null)$sql$, 'not_authorized');
select public.create_team('e8130000-0000-4000-8000-000000000004',
  'e8130000-0000-4000-8000-000000000010', 'K10 Team', null);

-- The write attempt's claim, whatever its caller checked before.
select pg_temp.expect_refusal('a suspended Büro member claiming a write attempt',
  $sql$select app_private.claim_write_attempt('e8130000-0000-4000-8000-000000000010',
    'e8130000-0000-4000-8000-000000000003', 'e8130000-0000-4000-8000-000000000040', 'k10_probe', '{}')$sql$,
  'not_authorized');
select pg_temp.expect_refusal('a Büro member claiming a write attempt in another organization',
  $sql$select app_private.claim_write_attempt('e8130000-0000-4000-8000-000000000011',
    'e8130000-0000-4000-8000-000000000004', 'e8130000-0000-4000-8000-000000000041', 'k10_probe', '{}')$sql$,
  'not_authorized');
do $$
begin
  if app_private.claim_write_attempt('e8130000-0000-4000-8000-000000000010',
      'e8130000-0000-4000-8000-000000000004', 'e8130000-0000-4000-8000-000000000042', 'k10_probe', '{}')
    is distinct from true
  then
    raise exception 'an active Büro member''s first claim was not taken';
  end if;
end $$;

insert into public.time_entries (id, user_id, organization_id, entry_type, timestamp, is_manual, status) values
('e8130000-0000-4000-8000-000000000070', 'e8130000-0000-4000-8000-000000000005',
 'e8130000-0000-4000-8000-000000000010', 'clock_in', now() - interval '1 hour', true, 'pending');
-- The approval of that entry by one person, with the version it has now.
create function pg_temp.approve_entry(p_actor_id uuid) returns text language sql as $$
  select format('select public.review_seen_time_entries(%L, %L, %L, ''approved'', array[%L]::uuid[])',
    p_actor_id, entry.organization_id,
    jsonb_build_array(jsonb_build_object('id', entry.id, 'updated_at', entry.updated_at)), entry.user_id)
  from public.time_entries entry where entry.id = 'e8130000-0000-4000-8000-000000000070'
$$;
grant execute on function pg_temp.approve_entry(uuid) to service_role;

-- Guards service_role runs: review_seen_time_entries, then those through app_private.lock_member_actor.
set local role service_role;
select pg_temp.expect_refusal('a suspended Büro member approving recorded time',
  pg_temp.approve_entry('e8130000-0000-4000-8000-000000000003'), 'not_a_member');
select pg_temp.expect_refusal('a Büro member whose suspension fell due approving recorded time',
  pg_temp.approve_entry('e8130000-0000-4000-8000-000000000007'), 'not_a_member');
do $$
begin
  if (select status from public.time_entries where id = 'e8130000-0000-4000-8000-000000000070')
      is distinct from 'pending'
  then
    raise exception 'a refused approval decided the entry';
  end if;
  execute pg_temp.approve_entry('e8130000-0000-4000-8000-000000000004');
  if (select status from public.time_entries where id = 'e8130000-0000-4000-8000-000000000070')
      is distinct from 'approved'
  then
    raise exception 'an active Büro member could not approve the entry';
  end if;
end $$;
select pg_temp.expect_refusal('a suspended Büro member replacing the logo',
  $sql$select public.replace_company_document_file('e8130000-0000-4000-8000-000000000003',
    'e8130000-0000-4000-8000-000000000010', 'logo', null, null,
    'e8130000-0000-4000-8000-000000000010/briefpapier/k10/logo', 'image/png', 2048,
    'e8130000-0000-4000-8000-000000000050')$sql$, 'not_authorized');
select pg_temp.expect_refusal('a Büro member replacing another organization''s logo',
  $sql$select public.replace_company_document_file('e8130000-0000-4000-8000-000000000004',
    'e8130000-0000-4000-8000-000000000011', 'logo', null, null,
    'e8130000-0000-4000-8000-000000000011/briefpapier/k10/logo', 'image/png', 2048,
    'e8130000-0000-4000-8000-000000000051')$sql$, 'not_authorized');
select pg_temp.expect_refusal('an employee replacing the logo',
  $sql$select public.replace_company_document_file('e8130000-0000-4000-8000-000000000005',
    'e8130000-0000-4000-8000-000000000010', 'logo', null, null,
    'e8130000-0000-4000-8000-000000000010/briefpapier/k10/logo', 'image/png', 2048,
    'e8130000-0000-4000-8000-000000000052')$sql$, 'not_authorized');
select pg_temp.expect_refusal('a Büro member saving a wholesaler login, which only an Admin may',
  $sql$select public.save_inventory_supplier_connection('e8130000-0000-4000-8000-000000000010',
    'e8130000-0000-4000-8000-000000000004', 'k10', 'e8130000-0000-4000-8000-000000000060', 'K10 Großhandel',
    'nutzer', null, 'sealed', 1::smallint, 'keep', null, null, null, null)$sql$, 'not_authorized');
select pg_temp.expect_refusal('an Admin saving another organization''s wholesaler login',
  $sql$select public.save_inventory_supplier_connection('e8130000-0000-4000-8000-000000000011',
    'e8130000-0000-4000-8000-000000000001', 'k10', 'e8130000-0000-4000-8000-000000000061', 'K10 Großhandel',
    'nutzer', null, 'sealed', 1::smallint, 'keep', null, null, null, null)$sql$, 'not_authorized');
select pg_temp.expect_refusal('a guard that names no role',
  $sql$select app_private.lock_member_actor('e8130000-0000-4000-8000-000000000010',
    'e8130000-0000-4000-8000-000000000001', null)$sql$, 'not_authorized');
reset role;

do $$
begin
  if (select count(*) from public.teams team
      where team.organization_id in ('e8130000-0000-4000-8000-000000000010', 'e8130000-0000-4000-8000-000000000011')
        and team.name like 'K10 Team%') <> 1
  then
    raise exception 'a refused team write left a team behind';
  end if;
  if (select count(*) from app_private.write_attempts attempt
      where attempt.organization_id in ('e8130000-0000-4000-8000-000000000010', 'e8130000-0000-4000-8000-000000000011')) <> 1
  then
    raise exception 'a refused claim left a write attempt behind';
  end if;
  if (select count(*) from public.company_document_profiles profile
      where profile.organization_id in ('e8130000-0000-4000-8000-000000000010', 'e8130000-0000-4000-8000-000000000011')) <> 0
  then
    raise exception 'a refused logo change created a profile';
  end if;
  if (select count(*) from public.inventory_suppliers supplier
      where supplier.organization_id in ('e8130000-0000-4000-8000-000000000010', 'e8130000-0000-4000-8000-000000000011')
        and supplier.name = 'K10 Großhandel') <> 0
  then
    raise exception 'a refused wholesaler login created a supplier';
  end if;
end $$;

rollback;
