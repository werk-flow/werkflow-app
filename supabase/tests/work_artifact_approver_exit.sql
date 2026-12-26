-- Who may approve an Arbeitsnachweis around an exit date
-- (werk-flow/werkflow-planning#1115). The rule is in
-- 20271222120064_keep_an_approver_until_the_exit_date.sql. One rolled-back
-- transaction.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select person.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  person.email, '', now(), '{}', jsonb_build_object('first_name', person.first_name, 'last_name', 'Austritt'),
  now(), now()
from (values
  ('11150000-0000-4000-8000-000000000001'::uuid, 'approver-exit-admin@example.test', 'Admin'),
  ('11150000-0000-4000-8000-000000000002'::uuid, 'approver-exit-office@example.test', 'Erika'),
  ('11150000-0000-4000-8000-000000000003'::uuid, 'approver-exit-named@example.test', 'Max'),
  ('11150000-0000-4000-8000-000000000004'::uuid, 'approver-exit-office-substitute@example.test', 'Lena'),
  ('11150000-0000-4000-8000-000000000005'::uuid, 'approver-exit-named-substitute@example.test', 'Jonas'),
  ('11150000-0000-4000-8000-000000000006'::uuid, 'approver-exit-foreign-admin@example.test', 'Fremd')
) as person(id, email, first_name);

insert into public.organizations (id, name, admin_id, unique_code) values
  ('11150000-0000-4000-8000-0000000000a0', 'Haustechnik Austritt',
   '11150000-0000-4000-8000-000000000001', 'EXITORGA'),
  ('11150000-0000-4000-8000-0000000000b0', 'Haustechnik Fremd',
   '11150000-0000-4000-8000-000000000006', 'EXITORGB');
insert into public.organization_members (organization_id, user_id, role) values
  ('11150000-0000-4000-8000-0000000000a0', '11150000-0000-4000-8000-000000000002', 'buero'),
  ('11150000-0000-4000-8000-0000000000a0', '11150000-0000-4000-8000-000000000003', 'employee'),
  ('11150000-0000-4000-8000-0000000000a0', '11150000-0000-4000-8000-000000000004', 'employee'),
  ('11150000-0000-4000-8000-0000000000a0', '11150000-0000-4000-8000-000000000005', 'employee');

-- A record begins with the membership, today; an exit before its entry is refused.
update public.employee_records set entry_date = current_date - 365
where organization_id in ('11150000-0000-4000-8000-0000000000a0', '11150000-0000-4000-8000-0000000000b0');

create function pg_temp.record_of(p_user_id uuid) returns uuid language sql as $$
  select id from public.employee_records where user_id = p_user_id;
$$;

insert into public.organization_responsibility_delegations (
  organization_id, responsibility, delegator_employee_record_id, substitute_employee_record_id,
  valid_from, valid_until
)
select '11150000-0000-4000-8000-0000000000a0', 'work_artifact_approval', pg_temp.record_of(pair.delegator),
  pg_temp.record_of(pair.substitute), current_date - 10, current_date + 10
from (values
  ('11150000-0000-4000-8000-000000000002'::uuid, '11150000-0000-4000-8000-000000000004'::uuid),
  ('11150000-0000-4000-8000-000000000003'::uuid, '11150000-0000-4000-8000-000000000005'::uuid)
) as pair(delegator, substitute);

-- Sets the exit date that many days from today in Berlin; null clears it, as a return does.
create function pg_temp.set_exit(p_user_id uuid, p_days integer) returns void language sql as $$
  update public.employee_records
  set exit_date = (clock_timestamp() at time zone 'Europe/Berlin')::date + p_days
  where id = pg_temp.record_of(p_user_id);
$$;

create function pg_temp.expect_approval(p_label text, p_actor uuid, p_expected boolean) returns void
language plpgsql as $$
begin
  if app_private.work_artifact_actor_can_approve('11150000-0000-4000-8000-0000000000a0', p_actor)
    is distinct from p_expected
  then
    raise exception '%: the approval is not %', p_label, p_expected;
  end if;
end;
$$;

-- The actor holds the approval until the leaver's exit date, and again after a return.
create function pg_temp.expect_until_exit(p_label text, p_actor uuid, p_leaver uuid) returns void
language plpgsql as $$
begin
  perform pg_temp.expect_approval(p_label || ', no exit date', p_actor, true);
  perform pg_temp.set_exit(p_leaver, 30);
  perform pg_temp.expect_approval(p_label || ', weeks before the exit date', p_actor, true);
  perform pg_temp.set_exit(p_leaver, 1);
  perform pg_temp.expect_approval(p_label || ', the day before the exit date', p_actor, true);
  perform pg_temp.set_exit(p_leaver, 0);
  perform pg_temp.expect_approval(p_label || ', on the exit date', p_actor, false);
  perform pg_temp.set_exit(p_leaver, -1);
  perform pg_temp.expect_approval(p_label || ', the day after the exit date', p_actor, false);
  perform pg_temp.set_exit(p_leaver, null);
  perform pg_temp.expect_approval(p_label || ', after a return', p_actor, true);
end;
$$;

do $$
declare
  v_org constant uuid := '11150000-0000-4000-8000-0000000000a0';
  v_office constant uuid := '11150000-0000-4000-8000-000000000002';
  v_named constant uuid := '11150000-0000-4000-8000-000000000003';
  v_office_substitute constant uuid := '11150000-0000-4000-8000-000000000004';
  v_named_substitute constant uuid := '11150000-0000-4000-8000-000000000005';
  v_foreign_admin constant uuid := '11150000-0000-4000-8000-000000000006';
  v_configuration uuid;
begin
  -- Nobody is named: Admin and Büro hold the approval.
  perform pg_temp.expect_until_exit('Büro by role', v_office, v_office);
  perform pg_temp.expect_until_exit('substitute of a Büro member', v_office_substitute, v_office);
  perform pg_temp.expect_until_exit('substitute who leaves', v_office_substitute, v_office_substitute);
  perform pg_temp.set_exit(v_named, 30);
  perform pg_temp.expect_approval('field worker with a planned exit', v_named, false);
  perform pg_temp.expect_approval('substitute of a field worker without the approval', v_named_substitute, false);
  perform pg_temp.set_exit(v_foreign_admin, 30);
  perform pg_temp.expect_approval('Admin of another organization with a planned exit', v_foreign_admin, false);

  -- One field worker is named.
  update public.organization_responsibility_configurations set effective_from = now() - interval '1 day'
  where organization_id = v_org;
  insert into public.organization_responsibility_configurations (organization_id, responsibility, mode)
  values (v_org, 'work_artifact_approval', 'selected') returning id into v_configuration;
  insert into public.organization_responsibility_assignments (
    organization_id, configuration_id, employee_record_id, source
  ) values (v_org, v_configuration, pg_temp.record_of(v_named), 'direct');
  perform pg_temp.set_exit(v_named, null);
  perform pg_temp.expect_until_exit('named holder', v_named, v_named);
  perform pg_temp.expect_until_exit('substitute of a named holder', v_named_substitute, v_named);
  perform pg_temp.set_exit(v_office, 30);
  perform pg_temp.expect_approval('Büro member beside a named holder', v_office, false);

  -- A person with a planned exit whose suspension fell due after this
  -- transaction began, and their substitute.
  perform pg_temp.set_exit(v_named, 30);
  insert into public.personnel_access_lifecycles (
    organization_id, employee_record_id, state, state_effective_at, scheduled_state, scheduled_for
  ) values (v_org, pg_temp.record_of(v_named), 'active', now() - interval '1 day', 'suspended',
    now() + (clock_timestamp() - now()) / 2);
  if not exists (
    select 1 from public.personnel_access_lifecycles
    where employee_record_id = pg_temp.record_of(v_named)
      and scheduled_for > now() and scheduled_for <= clock_timestamp()
  ) then
    raise exception 'the fixture''s scheduled suspension is not due between the transaction start and now';
  end if;
  perform pg_temp.expect_approval('named holder whose suspension fell due', v_named, false);
  perform pg_temp.expect_approval('substitute of a named holder whose suspension fell due', v_named_substitute, false);

  -- The same two, suspended before.
  update public.personnel_access_lifecycles
  set state = 'suspended', scheduled_state = null, scheduled_for = null
  where employee_record_id = pg_temp.record_of(v_named);
  perform pg_temp.expect_approval('suspended named holder', v_named, false);
  perform pg_temp.expect_approval('substitute of a suspended named holder', v_named_substitute, false);
end;
$$;

rollback;
