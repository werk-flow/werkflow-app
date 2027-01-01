-- The action decides overlap. Postgres must refuse the whole submission
-- if any write changed the revision of the day the action checked.
begin;
insert into auth.users (id, email, raw_user_meta_data)
select ('15330000-0000-4000-8000-00000000000' || n)::uuid, 'manual-save-' || n || '@example.test',
  '{"first_name":"Erika","last_name":"Beispiel"}'
from generate_series(1, 3) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('15330000-0000-4000-8000-000000000010', 'Manuelle Zeit', '15330000-0000-4000-8000-000000000001', 'MANZEIT'),
  ('15330000-0000-4000-8000-000000000020', 'Andere Firma', '15330000-0000-4000-8000-000000000003', 'FREMZEIT');
insert into public.organization_members (organization_id, user_id, role)
values ('15330000-0000-4000-8000-000000000010', '15330000-0000-4000-8000-000000000002', 'employee');

set local role service_role;
do $$
declare
  v_org constant uuid := '15330000-0000-4000-8000-000000000010';
  v_admin constant uuid := '15330000-0000-4000-8000-000000000001';
  v_person constant uuid := '15330000-0000-4000-8000-000000000002';
  v_foreign constant uuid := '15330000-0000-4000-8000-000000000003';
  v_pair constant jsonb := '[{"entry_type":"clock_in","timestamp":"2026-10-25T02:15:00+02:00"},
                             {"entry_type":"clock_out","timestamp":"2026-10-25T02:15:00+01:00"}]';
  v_revision bigint;
  v_count int;
begin
  if has_function_privilege('anon', 'public.insert_manual_time_entries'::regproc, 'execute')
    or has_function_privilege('authenticated', 'public.insert_manual_time_entries'::regproc, 'execute')
  then raise exception 'a browser can write manual time directly'; end if;

  begin
    perform public.insert_manual_time_entries(v_admin, 'admin', v_org, v_foreign, 0, v_pair, 'approved');
    raise exception 'the office entered time for another organization';
  exception when others then
    if sqlerrm <> 'target_not_a_member' then raise; end if;
  end;
  begin
    perform public.insert_manual_time_entries(v_person, 'employee', v_org, v_admin, 0, v_pair, 'approved');
    raise exception 'an employee entered time for the office';
  exception when others then
    if sqlerrm <> 'not_authorized' then raise; end if;
  end;

  select count(*) into v_count from public.insert_manual_time_entries(
    v_person, 'employee', v_org, v_person, 0, v_pair, 'pending'
  ) saved where saved.status = 'pending' and saved.reviewed_by is null and saved.reviewed_at is null;
  if v_count is distinct from 2 or (
    select max(timestamp) - min(timestamp) from public.time_entries where organization_id = v_org
  ) is distinct from interval '1 hour' then raise exception 'the repeated autumn hour lost time or approval'; end if;

  begin
    perform public.insert_manual_time_entries(v_admin, 'admin', v_org, v_person, 0, v_pair, 'approved');
    raise exception 'a second save of the same hours used a stale day';
  exception when others then
    if sqlerrm <> 'timeline_changed' then raise; end if;
  end;

  select revision into v_revision from public.time_timeline_revisions where organization_id = v_org;
  begin
    perform public.insert_manual_time_entries(v_admin, 'admin', v_org, v_person, v_revision,
      '[{"entry_type":"clock_in","timestamp":"2026-10-26T08:00:00+01:00"},{"entry_type":"clock_out"}]', 'approved');
    raise exception 'a submission without its end timestamp succeeded';
  exception when not_null_violation then
    if (select count(*) from public.time_entries where organization_id = v_org) <> 2 then
      raise exception 'a refused second row left a start behind';
    end if;
  end;

  select count(*) into v_count from public.insert_manual_time_entries(v_admin, 'admin', v_org, v_person,
    v_revision, '[{"entry_type":"clock_in","timestamp":"2026-10-26T08:00:00+01:00"}]', 'approved') saved
    where saved.reviewed_by = v_admin and saved.reviewed_at is not null and saved.status = 'approved';
  if v_count is distinct from 1 then raise exception 'the office save lost its reviewer'; end if;
end;
$$;
rollback;
