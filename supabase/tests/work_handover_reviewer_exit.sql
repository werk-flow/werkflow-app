-- A named Übergabe reviewer keeps the review until the Berlin exit date.
-- A delegation needs both people to remain eligible (werk-flow/werkflow-planning#1391).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select person.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  person.email, '', now(), '{}', jsonb_build_object('first_name', person.first_name, 'last_name', 'Review'),
  now(), now()
from (values
  ('13910000-0000-4000-8000-000000000001'::uuid, 'review-exit-admin@example.test', 'Admin'),
  ('13910000-0000-4000-8000-000000000002'::uuid, 'review-exit-holder@example.test', 'Erika'),
  ('13910000-0000-4000-8000-000000000003'::uuid, 'review-exit-substitute@example.test', 'Max'),
  ('13910000-0000-4000-8000-000000000004'::uuid, 'review-exit-foreign@example.test', 'Lena')
) as person(id, email, first_name);

insert into public.organizations (id, name, admin_id, unique_code) values
  ('13910000-0000-4000-8000-0000000000a0', 'Review A', '13910000-0000-4000-8000-000000000001', 'REVEXITA'),
  ('13910000-0000-4000-8000-0000000000b0', 'Review B', '13910000-0000-4000-8000-000000000004', 'REVEXITB');
insert into public.organization_members (organization_id, user_id, role) values
  ('13910000-0000-4000-8000-0000000000a0', '13910000-0000-4000-8000-000000000002', 'buero'),
  ('13910000-0000-4000-8000-0000000000a0', '13910000-0000-4000-8000-000000000003', 'employee');
insert into public.jobs (id, organization_id, title, job_number, created_by, execution_state) values
  ('13910000-0000-4000-8000-000000000010', '13910000-0000-4000-8000-0000000000a0',
   'Montage', 'REVIEW-1', '13910000-0000-4000-8000-000000000001', 'execution_complete');

create function pg_temp.expect_review(p_label text, p_actor uuid, p_expected boolean) returns void
language plpgsql as $$
declare
  v_org constant uuid := '13910000-0000-4000-8000-0000000000a0';
  v_job constant uuid := '13910000-0000-4000-8000-000000000010';
  v_gate jsonb;
begin
  if app_private.work_handover_actor_can_review(v_org, p_actor) is distinct from p_expected then
    raise exception '%: expected handover review permission to be %', p_label, p_expected;
  end if;
  if p_expected then
    v_gate := public.get_work_handover_gate_snapshot(v_org, p_actor, 'job', v_job);
    if nullif(v_gate ->> 'fingerprint', '') is null then
      raise exception '%: the finished job has no handover gate fingerprint', p_label;
    end if;
  end if;
end;
$$;

-- Change only one person's exit date at a time. Clearing it models a return.
create function pg_temp.expect_until_exit(p_label text, p_actor uuid, p_leaver_record uuid) returns void
language plpgsql as $$
declare
  v_days integer;
begin
  perform pg_temp.expect_review(p_label || ', no exit date', p_actor, true);
  foreach v_days in array array[30, 1, 0, -1, null] loop
    update public.employee_records
    set exit_date = (clock_timestamp() at time zone 'Europe/Berlin')::date + v_days
    where organization_id = '13910000-0000-4000-8000-0000000000a0' and id = p_leaver_record;
    perform pg_temp.expect_review(
      p_label || coalesce(', days until exit: ' || v_days, ', after return'),
      p_actor, v_days is null or v_days > 0
    );
  end loop;
end;
$$;

do $$
declare
  v_org constant uuid := '13910000-0000-4000-8000-0000000000a0';
  v_admin constant uuid := '13910000-0000-4000-8000-000000000001';
  v_holder constant uuid := '13910000-0000-4000-8000-000000000002';
  v_substitute constant uuid := '13910000-0000-4000-8000-000000000003';
  v_foreign_admin constant uuid := '13910000-0000-4000-8000-000000000004';
  v_today constant date := (clock_timestamp() at time zone 'Europe/Berlin')::date;
  v_holder_record uuid;
  v_substitute_record uuid;
  v_configuration uuid;
  v_delegation uuid;
begin
  update public.employee_records set entry_date = v_today - 365 where organization_id = v_org;
  select id into strict v_holder_record from public.employee_records
  where organization_id = v_org and user_id = v_holder;
  select id into strict v_substitute_record from public.employee_records
  where organization_id = v_org and user_id = v_substitute;

  insert into public.organization_responsibility_delegations (
    organization_id, responsibility, delegator_employee_record_id, substitute_employee_record_id,
    valid_from, valid_until
  ) values (v_org, 'work_handover_review', v_holder_record, v_substitute_record, v_today - 10, v_today + 10)
  returning id into v_delegation;

  -- Move the stored defaults into the future to exercise the implicit default.
  update public.organization_responsibility_configurations set effective_from = effective_from + interval '1 day'
  where organization_id = v_org and responsibility = 'work_handover_review';
  perform pg_temp.expect_until_exit('implicit Büro default, delegator leaves', v_substitute, v_holder_record);
  perform pg_temp.expect_review('Admin of another organization', v_foreign_admin, false);

  update public.organization_responsibility_configurations set effective_from = effective_from - interval '3 days'
  where organization_id = v_org and responsibility = 'work_handover_review';
  if not found then raise exception 'missing stored handover default'; end if;
  perform pg_temp.expect_until_exit('stored Büro default, delegator leaves', v_substitute, v_holder_record);
  perform pg_temp.expect_until_exit('stored Büro default, substitute leaves', v_substitute, v_substitute_record);
  update public.employee_records set exit_date = v_today where id = v_holder_record;
  perform pg_temp.expect_review('direct Büro default depends on role and access', v_holder, true);
  update public.employee_records set exit_date = null where id = v_holder_record;

  update public.organization_members set role = 'employee' where organization_id = v_org and user_id = v_holder;
  update public.organization_responsibility_configurations set effective_from = now() - interval '1 day'
  where organization_id = v_org and responsibility = 'work_handover_review' and effective_from > now()
  returning id into strict v_configuration;
  if exists (
    select 1 from public.organization_responsibility_assignments
    where configuration_id = v_configuration and employee_record_id = v_holder_record
  ) then raise exception 'the refreshed default still names the former Büro member'; end if;
  perform pg_temp.expect_review('former Büro member after demotion', v_holder, false);
  perform pg_temp.expect_review('substitute after demotion', v_substitute, false);
  perform pg_temp.expect_review('Admin still holds the refreshed default', v_admin, true);

  -- Name the same employee. Neither employee has an independent role grant.
  insert into public.organization_responsibility_configurations (organization_id, responsibility, mode, effective_from)
  values (v_org, 'work_handover_review', 'selected', now()) returning id into v_configuration;
  insert into public.organization_responsibility_assignments (
    organization_id, configuration_id, employee_record_id, source
  ) values (v_org, v_configuration, v_holder_record, 'direct');
  perform pg_temp.expect_review('named reviewer replaces the Admin default', v_admin, false);
  perform pg_temp.expect_until_exit('named reviewer leaves', v_holder, v_holder_record);
  perform pg_temp.expect_until_exit('named reviewer, substitute leaves', v_substitute, v_substitute_record);
  perform pg_temp.expect_until_exit('named reviewer, delegator leaves', v_substitute, v_holder_record);

  update public.organization_responsibility_delegations set revoked_from = v_today where id = v_delegation;
  perform pg_temp.expect_review('delegation revoked today', v_substitute, false);
  update public.organization_responsibility_delegations set revoked_from = null, valid_until = v_today - 1
  where id = v_delegation;
  perform pg_temp.expect_review('delegation expired yesterday', v_substitute, false);
  update public.organization_responsibility_delegations set valid_until = v_today where id = v_delegation;
  perform pg_temp.expect_review('last day of delegation', v_substitute, true);

  insert into public.personnel_access_lifecycles (
    organization_id, employee_record_id, state, state_effective_at, scheduled_state, scheduled_for
  ) values (v_org, v_holder_record, 'active', now() - interval '1 day', 'suspended',
    now() + (clock_timestamp() - now()) / 2);
  if not exists (
    select 1 from public.personnel_access_lifecycles
    where organization_id = v_org and employee_record_id = v_holder_record
      and scheduled_for > now() and scheduled_for <= clock_timestamp()
  ) then raise exception 'the suspension must fall due between transaction start and review'; end if;
  perform pg_temp.expect_review('named reviewer whose suspension fell due', v_holder, false);
  perform pg_temp.expect_review('substitute whose delegator suspension fell due', v_substitute, false);

  update public.personnel_access_lifecycles set state = 'suspended', scheduled_state = null, scheduled_for = null
  where organization_id = v_org and employee_record_id = v_holder_record;
  perform pg_temp.expect_review('suspended named reviewer', v_holder, false);
  perform pg_temp.expect_review('substitute of a suspended reviewer', v_substitute, false);

  update public.personnel_access_lifecycles set state = 'active'
  where organization_id = v_org and employee_record_id = v_holder_record;
  perform pg_temp.expect_review('substitute after reviewer reactivation', v_substitute, true);
  insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
  values (v_org, v_substitute_record, 'suspended', now());
  perform pg_temp.expect_review('suspended substitute of an active reviewer', v_substitute, false);

  -- The selection was effective at transaction start. The new default takes effect now.
  perform pg_temp.expect_review('named reviewer before the return to the default', v_holder, true);
  perform public.apply_responsibility_configuration(
    v_org, 'work_handover_review', 'role_default', null, v_admin, v_configuration
  );
  perform pg_temp.expect_review('the default restored during the transaction excludes the former reviewer',
    v_holder, false);
end;
$$;

rollback;
