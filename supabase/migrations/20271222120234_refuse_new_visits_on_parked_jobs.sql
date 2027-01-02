create or replace function app_private.validate_planning_occurrence_org()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  scheduling boolean;
  linked_job record;
  linked_series record;
begin
  if new.job_id is not null then
    scheduling := new.status = 'scheduled' and (
      tg_op = 'INSERT' or new.job_id is distinct from old.job_id or new.status is distinct from old.status
    );
    -- The job form moves its own visit with an upsert, whose insert comes here
    -- first. A visit that is scheduled already is moved, not added.
    if scheduling and tg_op = 'INSERT' and new.legacy_source_job_id is not null then
      scheduling := not exists (
        select 1 from public.planning_occurrences visit
        where visit.legacy_source_job_id = new.legacy_source_job_id and visit.status = 'scheduled'
      );
    end if;
    if scheduling then
      -- Parking holds the job FOR UPDATE while it cancels its scheduled visits.
      -- Wait for that decision before accepting a new visit.
      select organization_id, status into linked_job
      from public.jobs where id = new.job_id
      for key share;
    else
      select organization_id, status into linked_job
      from public.jobs where id = new.job_id;
    end if;

    if not found or linked_job.organization_id <> new.organization_id then
      raise exception 'planning occurrence job organization mismatch';
    end if;
    if scheduling and linked_job.status = 'geparkt' then
      raise exception 'planning_job_parked';
    end if;
  end if;

  if new.series_id is not null then
    select organization_id, lineage_id, job_id, entry_kind
      into linked_series
    from public.planning_series
    where id = new.series_id;

    if not found
      or linked_series.organization_id <> new.organization_id
      or linked_series.lineage_id <> new.series_lineage_id
      or linked_series.entry_kind <> new.entry_kind
      or linked_series.job_id is distinct from new.job_id then
      raise exception 'planning occurrence series mismatch';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.search_planning_options(
  p_organization_id uuid,
  p_kind text,
  p_query text default '',
  p_offset integer default 0,
  p_selected_ids uuid[] default '{}',
  p_default_user_ids uuid[] default '{}'
) returns jsonb
language sql stable security invoker set search_path = ''
as $function$
  with candidates as not materialized (
    select employee.id as value,
      coalesce(nullif(btrim(concat_ws(' ',
        coalesce(nullif(btrim(profile.first_name), ''), employee.first_name),
        coalesce(nullif(btrim(profile.last_name), ''), employee.last_name))), ''),
        employee.employee_number, 'Unbenannt') as label,
      case when employee.user_id is null then 'Ohne App-Zugang' else employee.employee_number end as description,
      employee.user_id as "userId",
      (employee.exit_date is null or employee.exit_date >= (now() at time zone 'Europe/Berlin')::date) as eligible,
      null::text as record_number
    from public.employee_records employee
    left join public.profiles profile on profile.id = employee.user_id
    where p_kind = 'employees' and employee.organization_id = p_organization_id
    union all
    select job.id,
      concat_ws(' · ', nullif(job.job_number, ''),
        coalesce(nullif(btrim(job.title), ''), nullif(btrim(job.description), ''), 'Ohne Titel')),
      project.name, null::uuid, job.status not in ('fertig', 'geparkt'), job.job_number
    from public.jobs job
    left join public.projects project on project.id = job.project_id and project.organization_id = p_organization_id
    where p_kind = 'jobs' and job.organization_id = p_organization_id
    union all
    select team.id, team.name, null::text, null::uuid, team.dissolved_at is null, null::text
    from public.teams team
    where p_kind = 'teams' and team.organization_id = p_organization_id
  ), ordered as not materialized (
    select candidates.*,
      coalesce(record_number !~ '^[A-Z]+-[0-9]{4}-[0-9]+$', true) as number_unmatched,
      substring(record_number from '^([A-Z]+)-[0-9]{4}-[0-9]+$') as number_prefix,
      substring(record_number from '^[A-Z]+-([0-9]{4})-[0-9]+$')::integer as number_year,
      substring(record_number from '^[A-Z]+-[0-9]{4}-([0-9]+)$')::numeric as number_sequence
    from candidates
  ), page as materialized (
    select * from ordered
    where eligible and position(lower(btrim(p_query)) in lower(label || ' ' || coalesce(description, ''))) > 0
    order by number_unmatched, number_prefix, number_year, number_sequence, lower(label), value
    limit 51 offset greatest(p_offset, 0)
  ), choices as (
    select * from page
    order by number_unmatched, number_prefix, number_year, number_sequence, lower(label), value
    limit 50
  ), selected as (
    select * from ordered
    where value = any(p_selected_ids) or (eligible and "userId" = any(p_default_user_ids))
  )
  select jsonb_build_object(
    'options', coalesce((select jsonb_agg(
      to_jsonb(choices) - '{eligible,record_number,number_unmatched,number_prefix,number_year,number_sequence}'::text[]
      order by number_unmatched, number_prefix, number_year, number_sequence, lower(label), value) from choices), '[]'::jsonb),
    'selected', coalesce((select jsonb_agg(
      to_jsonb(selected) - '{eligible,record_number,number_unmatched,number_prefix,number_year,number_sequence}'::text[]
      order by number_unmatched, number_prefix, number_year, number_sequence, lower(label), value) from selected), '[]'::jsonb),
    'hasMore', (select count(*) > 50 from page)
  );
$function$;
