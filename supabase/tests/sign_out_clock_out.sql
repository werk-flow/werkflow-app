-- insert_sign_out_clock_out ends the clock of the person who signs out, in one organization, at the
-- revision the action read.
begin;
insert into auth.users (id, email, raw_user_meta_data)
select ('15830000-0000-4000-8000-00000000000' || n)::uuid, 'sign-out-' || n || '@example.test',
  '{"first_name":"Erika","last_name":"Beispiel"}'
from generate_series(1, 2) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('15830000-0000-4000-8000-000000000010', 'Abmeldung', '15830000-0000-4000-8000-000000000001', 'ABMELDEN'),
  ('15830000-0000-4000-8000-000000000020', 'Andere Firma', '15830000-0000-4000-8000-000000000001', 'ABFREMD');
insert into public.organization_members (organization_id, user_id, role)
values ('15830000-0000-4000-8000-000000000010', '15830000-0000-4000-8000-000000000002', 'employee');
insert into public.time_entries (organization_id, user_id, entry_type, timestamp, is_manual, status)
values ('15830000-0000-4000-8000-000000000010', '15830000-0000-4000-8000-000000000002',
  'clock_in', now() - interval '1 minute', true, 'approved');

-- The error of a sign-out, or null.
create function pg_temp.refusal(p_organization integer, p_revision bigint) returns text language plpgsql as $$
begin
  if public.insert_sign_out_clock_out('15830000-0000-4000-8000-000000000002',
    ('15830000-0000-4000-8000-0000000000' || p_organization)::uuid, p_revision, now()) is null
  then return 'no entry named'; end if;
  return null;
exception when others then
  return sqlerrm;
end;
$$;
grant execute on function pg_temp.refusal(integer, bigint) to service_role;
create function pg_temp.ends() returns bigint language sql security definer as $$
  select count(*) from public.time_entries
  where organization_id in ('15830000-0000-4000-8000-000000000010', '15830000-0000-4000-8000-000000000020')
    and entry_type = 'clock_out'
$$;
grant execute on function pg_temp.ends() to service_role;

set local role service_role;
do $$
declare
  v_org constant uuid := '15830000-0000-4000-8000-000000000010';
  v_person constant uuid := '15830000-0000-4000-8000-000000000002';
  v_function constant regprocedure := 'public.insert_sign_out_clock_out(uuid,uuid,bigint,timestamptz)';
  v_revision bigint;
begin
  if has_function_privilege('anon', v_function, 'execute')
    or has_function_privilege('authenticated', v_function, 'execute')
  then raise exception 'a browser can write the end of a sign-out directly'; end if;

  select revision into v_revision from public.time_timeline_revisions where organization_id = v_org;
  if pg_temp.refusal(20, 0) is distinct from 'not_authorized' then
    raise exception 'a sign-out wrote time into an organization the person does not belong to';
  end if;
  if pg_temp.refusal(10, v_revision - 1) is distinct from 'timeline_changed' then
    raise exception 'a sign-out ended a day that changed since it was read';
  end if;
  if pg_temp.ends() is distinct from 0 then raise exception 'a refused sign-out left an end behind'; end if;

  if pg_temp.refusal(10, v_revision) is not null then raise exception 'the sign-out did not end the day'; end if;
  if (select count(*) from public.time_entries
    where organization_id = v_org and user_id = v_person and entry_type = 'clock_out'
      and not is_manual and status = 'approved' and job_id is null and reviewed_by is null) <> 1
  then raise exception 'the end of a sign-out is not one approved entry of the clock'; end if;
  if pg_temp.refusal(10, v_revision) is distinct from 'timeline_changed' or pg_temp.ends() is distinct from 1 then
    raise exception 'a second sign-out wrote a second end';
  end if;
end;
$$;

-- The current month closes. Its close version is a placeholder: the foreign key is deferred to
-- commit, and this file rolls back.
reset role;
insert into public.time_periods (
  organization_id, period_start_date, period_end_date, prepared_by, state, current_close_version_id
)
select '15830000-0000-4000-8000-000000000010', month.start_date,
  (month.start_date + interval '1 month - 1 day')::date, '15830000-0000-4000-8000-000000000001', 'closed', gen_random_uuid()
from (select date_trunc('month', now() at time zone 'Europe/Berlin')::date as start_date) month;
set local role service_role;
do $$
begin
  if pg_temp.refusal(10, (select revision from public.time_timeline_revisions
      where organization_id = '15830000-0000-4000-8000-000000000010')) is distinct from 'period_closed'
    or pg_temp.ends() is distinct from 1
  then raise exception 'a sign-out wrote time into a closed month'; end if;
end;
$$;
rollback;
