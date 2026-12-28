-- Who may approve an Arbeitsnachweis and time around an exit date
-- (werk-flow/werkflow-planning#1115, werk-flow/werkflow-planning#1406).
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
  ('11150000-0000-4000-8000-000000000006'::uuid, 'approver-exit-foreign-admin@example.test', 'Fremd'),
  ('11150000-0000-4000-8000-000000000007'::uuid, 'approver-exit-worker@example.test', 'Paul'),
  ('11150000-0000-4000-8000-000000000008'::uuid, 'approver-exit-successor@example.test', 'Nora')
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
  ('11150000-0000-4000-8000-0000000000a0', '11150000-0000-4000-8000-000000000005', 'employee'),
  ('11150000-0000-4000-8000-0000000000a0', '11150000-0000-4000-8000-000000000007', 'employee');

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
select '11150000-0000-4000-8000-0000000000a0', responsibility.held, pg_temp.record_of(pair.delegator),
  pg_temp.record_of(pair.substitute), current_date - 10, current_date + 10
from (values
  ('11150000-0000-4000-8000-000000000002'::uuid, '11150000-0000-4000-8000-000000000004'::uuid),
  ('11150000-0000-4000-8000-000000000003'::uuid, '11150000-0000-4000-8000-000000000005'::uuid)
) as pair(delegator, substitute)
cross join (values
  ('work_artifact_approval'::public.organization_responsibility), ('time_approval')
) as responsibility(held);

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

-- Time corrections for field worker 7, periods and the Zeitkonto.
create function pg_temp.expect_time_approval(p_label text, p_actor uuid, p_expected boolean) returns void
language plpgsql as $$
begin
  if app_private.is_time_approval_holder('11150000-0000-4000-8000-0000000000a0', p_actor,
    '11150000-0000-4000-8000-000000000007') is distinct from p_expected
  then
    raise exception '%: the approval of a time correction is not %', p_label, p_expected;
  end if;
  if app_private.is_p1_23_time_holder('11150000-0000-4000-8000-0000000000a0', p_actor)
    is distinct from p_expected
  then
    raise exception '%: the approval of a Periode is not %', p_label, p_expected;
  end if;
  if (app_private.p1_23_time_approval_source('11150000-0000-4000-8000-0000000000a0', p_actor) is not null)
    is distinct from p_expected
  then
    raise exception '%: Zeitkonto approval authority is not %', p_label, p_expected;
  end if;
end;
$$;

create function pg_temp.expect_approvals(p_label text, p_actor uuid, p_expected boolean) returns void
language plpgsql as $$
begin
  perform pg_temp.expect_approval(p_label, p_actor, p_expected);
  perform pg_temp.expect_time_approval(p_label, p_actor, p_expected);
end;
$$;

-- Move the stored configurations together to preserve their order.
create function pg_temp.move_configurations(p_by interval) returns void language sql as $$
  update public.organization_responsibility_configurations set effective_from = effective_from + p_by
  where organization_id = '11150000-0000-4000-8000-0000000000a0';
$$;

-- The actor holds the approvals until the leaver's exit date, and again after a return.
create function pg_temp.expect_until_exit(p_label text, p_actor uuid, p_leaver uuid) returns void
language plpgsql as $$
begin
  perform pg_temp.expect_approvals(p_label || ', no exit date', p_actor, true);
  perform pg_temp.set_exit(p_leaver, 30);
  perform pg_temp.expect_approvals(p_label || ', weeks before the exit date', p_actor, true);
  perform pg_temp.set_exit(p_leaver, 1);
  perform pg_temp.expect_approvals(p_label || ', the day before the exit date', p_actor, true);
  perform pg_temp.set_exit(p_leaver, 0);
  perform pg_temp.expect_approvals(p_label || ', on the exit date', p_actor, false);
  perform pg_temp.set_exit(p_leaver, -1);
  perform pg_temp.expect_approvals(p_label || ', the day after the exit date', p_actor, false);
  perform pg_temp.set_exit(p_leaver, null);
  perform pg_temp.expect_approvals(p_label || ', after a return', p_actor, true);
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
  v_admin constant uuid := '11150000-0000-4000-8000-000000000001';
  v_successor constant uuid := '11150000-0000-4000-8000-000000000008';
  v_worker constant uuid := '11150000-0000-4000-8000-000000000007';
  v_today constant date := (clock_timestamp() at time zone 'Europe/Berlin')::date;
  v_responsibility public.organization_responsibility;
  v_configuration uuid;
  v_delegation uuid;
begin
  -- No configuration applies yet: Admin and Büro hold the approvals.
  perform pg_temp.move_configurations(interval '1 day');
  perform pg_temp.expect_until_exit('Büro without a configuration', v_office, v_office);

  -- The stored default. It is written anew when the successor of a Büro member
  -- with a planned exit joins.
  perform pg_temp.move_configurations(interval '-2 days');
  perform pg_temp.set_exit(v_office, 30);
  insert into public.organization_members (organization_id, user_id, role) values (v_org, v_successor, 'buero');
  perform pg_temp.move_configurations(interval '-1 day');
  perform pg_temp.expect_approvals('successor', v_successor, true);
  perform pg_temp.expect_approvals('Büro after the successor joined', v_office, true);
  perform pg_temp.expect_approvals('substitute after the successor joined', v_office_substitute, true);
  perform pg_temp.set_exit(v_office, null);
  perform pg_temp.expect_until_exit('Büro by role', v_office, v_office);
  perform pg_temp.expect_until_exit('substitute of a Büro member', v_office_substitute, v_office);
  perform pg_temp.expect_until_exit('substitute who leaves', v_office_substitute, v_office_substitute);
  perform pg_temp.set_exit(v_named, 30);
  perform pg_temp.expect_approvals('field worker with a planned exit', v_named, false);
  perform pg_temp.expect_approvals('substitute of a field worker without the approval', v_named_substitute, false);
  perform pg_temp.set_exit(v_foreign_admin, 30);
  perform pg_temp.expect_approvals('Admin of another organization with a planned exit', v_foreign_admin, false);

  -- The default is already effective. Only the first day of a new window
  -- must precede both exit dates.
  perform pg_temp.set_exit(v_office, 7);
  begin
    perform public.create_responsibility_delegation(v_org, 'time_approval',
      pg_temp.record_of(v_office), pg_temp.record_of(v_worker), v_today + 7, v_today + 10, null, v_admin);
    raise exception 'a delegation started on the holder''s exit date';
  exception when others then
    if sqlerrm is distinct from 'responsibility_delegator_not_current_holder' then raise; end if;
  end;
  perform pg_temp.set_exit(v_office, null);
  perform pg_temp.set_exit(v_worker, 7);
  begin
    perform public.create_responsibility_delegation(v_org, 'time_approval',
      pg_temp.record_of(v_office), pg_temp.record_of(v_worker), v_today + 7, v_today + 10, null, v_admin);
    raise exception 'a delegation started on the substitute''s exit date';
  exception when others then
    if sqlerrm is distinct from 'responsibility_substitute_not_active_member' then raise; end if;
  end;
  -- The holder leaves during next week's cover. The substitute leaves later.
  perform pg_temp.set_exit(v_office, 9);
  perform pg_temp.set_exit(v_worker, 30);
  perform public.create_responsibility_delegation(v_org, 'time_approval',
    pg_temp.record_of(v_office), pg_temp.record_of(v_worker), v_today + 7, v_today + 10, null, v_admin);
  perform pg_temp.set_exit(v_office, null);

  perform pg_temp.set_exit(v_worker, 1);
  v_delegation := public.create_responsibility_delegation(v_org, 'work_artifact_approval',
    pg_temp.record_of(v_office), pg_temp.record_of(v_worker), v_today, v_today + 2, null, v_admin);
  if not exists (
    select 1 from public.organization_responsibility_delegations
    where organization_id = v_org and id = v_delegation and valid_from = v_today and valid_until = v_today + 2
  ) then raise exception 'a planned exit changed the saved substitution window'; end if;
  perform pg_temp.expect_approval('a window crossing tomorrow''s exit date', v_worker, true);
  perform pg_temp.set_exit(v_worker, 0);
  perform pg_temp.expect_approval('the same window on the substitute''s exit date', v_worker, false);
  perform pg_temp.expect_approval('the holder on the substitute''s exit date', v_office, true);
  perform pg_temp.set_exit(v_worker, null);

  -- The previous default predates the transaction. The new selection takes effect now.
  perform pg_temp.set_exit(v_named, null);
  foreach v_responsibility in array
    array['work_artifact_approval', 'time_approval']::public.organization_responsibility[]
  loop
    select id into v_configuration from public.organization_responsibility_configurations
    where organization_id = v_org and responsibility = v_responsibility
    order by effective_from desc, created_at desc, id desc limit 1;
    v_configuration := public.apply_responsibility_configuration(
      v_org, v_responsibility, 'selected', array[pg_temp.record_of(v_named)], v_admin, v_configuration
    );
  end loop;
  perform pg_temp.expect_approvals('Büro after the selection took effect', v_office, false);
  perform pg_temp.expect_approvals('new holder as soon as the selection took effect', v_named, true);

  -- Isolate access timing from configuration timing for the remaining checks.
  perform pg_temp.move_configurations(interval '-1 day');
  perform pg_temp.expect_until_exit('named holder', v_named, v_named);
  perform pg_temp.expect_until_exit('substitute of a named holder', v_named_substitute, v_named);
  perform pg_temp.set_exit(v_office, 30);
  perform pg_temp.expect_approvals('Büro member beside a named holder', v_office, false);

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
  perform pg_temp.expect_approvals('named holder whose suspension fell due', v_named, false);
  perform pg_temp.expect_approvals('substitute of a named holder whose suspension fell due', v_named_substitute, false);

  -- The same two, suspended before.
  update public.personnel_access_lifecycles
  set state = 'suspended', scheduled_state = null, scheduled_for = null
  where employee_record_id = pg_temp.record_of(v_named);
  perform pg_temp.expect_approvals('suspended named holder', v_named, false);
  perform pg_temp.expect_approvals('substitute of a suspended named holder', v_named_substitute, false);

  -- The owner returns to the default while the Büro member has a planned exit.
  -- The function compares with the newest configuration, here the named one.
  perform public.apply_responsibility_configuration(
    v_org, 'time_approval', 'role_default', null, v_admin, v_configuration
  );
  perform pg_temp.expect_time_approval('Büro after the return to the default', v_office, true);
  perform pg_temp.expect_time_approval('substitute after the return to the default', v_office_substitute, true);

  -- A stored default needs one person without an exit date.
  select id into v_configuration from public.organization_responsibility_configurations
  where organization_id = v_org and responsibility = 'time_approval'
  order by effective_from desc limit 1;
  perform pg_temp.set_exit(v_admin, 30);
  perform pg_temp.set_exit(v_successor, 30);
  begin
    perform public.apply_responsibility_configuration(
      v_org, 'time_approval', 'role_default', null, v_admin, v_configuration
    );
    raise exception 'the default was stored although everybody has an exit date';
  exception when others then
    if sqlerrm is distinct from 'responsibility_requires_active_holder' then raise; end if;
  end;
  -- The field worker, whose exit is planned too, becomes Büro.
  begin
    update public.organization_members set role = 'buero'
    where organization_id = v_org and user_id = v_named;
    raise exception 'a membership change stored the default although everybody has an exit date';
  exception when others then
    if sqlerrm is distinct from 'responsibility_requires_active_holder' then raise; end if;
  end;
end;
$$;

rollback;
