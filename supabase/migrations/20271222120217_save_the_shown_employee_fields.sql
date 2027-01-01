-- The previous release sends just the changed fields. New editors include the
-- values they saw in _expected. Neither a repeat nor a stale edit writes history.
-- Keep the existing lock order: employee record, then the actor's effective
-- membership. The row lock also serializes employment transitions with this edit.
create or replace function public.update_employee_master_data(
  p_actor_id uuid,
  p_organization_id uuid,
  p_record_id uuid,
  p_patch jsonb
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_expected jsonb := p_patch -> '_expected';
  v_previous public.employee_records;
  v_changes jsonb;
  v_constraint text;
begin
  if v_expected is not null then
    if jsonb_typeof(v_expected) <> 'object' then raise exception 'invalid_input'; end if;
    p_patch := p_patch - '_expected';
    if not (v_expected ?& array(select jsonb_object_keys(p_patch)))
      or not (p_patch ?& array(select jsonb_object_keys(v_expected)))
      or exists (select 1 from jsonb_each(v_expected) field where jsonb_typeof(field.value) not in ('string', 'null'))
    then
      raise exception 'invalid_input';
    end if;
  end if;

  if p_actor_id is null or p_organization_id is null or p_record_id is null
    or jsonb_typeof(p_patch) is distinct from 'object'
    or exists (
      select 1 from jsonb_each(p_patch) as field
      where field.key not in (
          'employee_number', 'first_name', 'last_name', 'phone', 'private_email', 'street',
          'postal_code', 'city', 'emergency_contact_name', 'emergency_contact_phone',
          'entry_date', 'exit_date', 'notes'
        )
        or jsonb_typeof(field.value) not in ('string', 'null')
    )
  then
    raise exception 'invalid_input';
  end if;

  select * into v_previous from public.employee_records record
  where record.organization_id = p_organization_id and record.id = p_record_id
  for no key update;
  if not found then raise exception 'record_not_found'; end if;
  perform app_private.lock_qualification_actor(p_organization_id, p_actor_id, array['admin', 'buero']::public.org_role[]);

  if v_expected is not null then
    if app_private.shows_same_values(p_patch, to_jsonb(v_previous)) then return; end if;
    if not app_private.shows_same_values(v_expected, to_jsonb(v_previous)) then
      raise exception 'stale_version';
    end if;
  end if;

  select coalesce(jsonb_object_agg(field.key, jsonb_build_object('from', to_jsonb(v_previous) -> field.key, 'to', field.value)), '{}'::jsonb)
  into v_changes
  from jsonb_each(p_patch) as field
  where (to_jsonb(v_previous) -> field.key) is distinct from field.value;

  if v_changes = '{}'::jsonb then return; end if;
  if v_previous.user_id is not null and (v_changes ? 'first_name' or v_changes ? 'last_name') then
    raise exception 'name_managed_by_profile';
  end if;

  begin
    update public.employee_records record
    set employee_number = case when v_changes ? 'employee_number' then v_changes -> 'employee_number' ->> 'to' else record.employee_number end,
        first_name = case when v_changes ? 'first_name' then v_changes -> 'first_name' ->> 'to' else record.first_name end,
        last_name = case when v_changes ? 'last_name' then v_changes -> 'last_name' ->> 'to' else record.last_name end,
        phone = case when v_changes ? 'phone' then v_changes -> 'phone' ->> 'to' else record.phone end,
        private_email = case when v_changes ? 'private_email' then v_changes -> 'private_email' ->> 'to' else record.private_email end,
        street = case when v_changes ? 'street' then v_changes -> 'street' ->> 'to' else record.street end,
        postal_code = case when v_changes ? 'postal_code' then v_changes -> 'postal_code' ->> 'to' else record.postal_code end,
        city = case when v_changes ? 'city' then v_changes -> 'city' ->> 'to' else record.city end,
        emergency_contact_name = case when v_changes ? 'emergency_contact_name'
          then v_changes -> 'emergency_contact_name' ->> 'to' else record.emergency_contact_name end,
        emergency_contact_phone = case when v_changes ? 'emergency_contact_phone'
          then v_changes -> 'emergency_contact_phone' ->> 'to' else record.emergency_contact_phone end,
        entry_date = case when v_changes ? 'entry_date' then (v_changes -> 'entry_date' ->> 'to')::date else record.entry_date end,
        exit_date = case when v_changes ? 'exit_date' then (v_changes -> 'exit_date' ->> 'to')::date else record.exit_date end,
        notes = case when v_changes ? 'notes' then v_changes -> 'notes' ->> 'to' else record.notes end
    where record.organization_id = p_organization_id and record.id = p_record_id;
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'employee_records_org_number_unique' then raise exception 'number_taken'; end if;
      raise;
    when check_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'employee_records_exit_after_entry' then raise exception 'exit_before_entry'; end if;
      raise;
  end;

  insert into public.employee_record_events (
    organization_id, employee_record_id, event_type, event_payload, created_by
  ) values (
    p_organization_id, p_record_id, 'master_data_updated', jsonb_build_object('changes', v_changes), p_actor_id
  );
end;
$$;
