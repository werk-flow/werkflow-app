-- The dependency dialog opens with the first 25 choices in one company.
-- Keep the job keys in the reader's natural order, down to the id for ties.
create index jobs_predecessor_order_idx on public.jobs (
  organization_id,
  (coalesce(job_number !~ '^[A-Z]+-[0-9]{4}-[0-9]+$', true)),
  (substring(job_number from '^([A-Z]+)-[0-9]{4}-[0-9]+$')),
  (substring(job_number from '^[A-Z]+-([0-9]{4})-[0-9]+$')::integer),
  (substring(job_number from '^[A-Z]+-[0-9]{4}-([0-9]+)$')::numeric),
  job_number, id
);

create index job_instruction_items_org_created_idx on public.job_instruction_items (organization_id, created_at);

create or replace function public.search_work_predecessor_options(
  p_organization_id uuid,
  p_kind text,
  p_search text default '',
  p_limit integer default 50
) returns jsonb language sql stable security invoker set search_path = '' as $$
  -- Keep the empty job search out of the materialized set. The index
  -- supplies the array in order and the scan stops at the caller's limit.
  select case when p_kind = 'job' and coalesce(p_search, '') = '' then
    to_jsonb(array(
      select jsonb_build_object('id', id, 'number', job_number, 'title', title)
      from public.jobs
      where organization_id = p_organization_id
      order by coalesce(job_number !~ '^[A-Z]+-[0-9]{4}-[0-9]+$', true),
        substring(job_number from '^([A-Z]+)-[0-9]{4}-[0-9]+$'),
        substring(job_number from '^[A-Z]+-([0-9]{4})-[0-9]+$')::integer,
        substring(job_number from '^[A-Z]+-[0-9]{4}-([0-9]+)$')::numeric,
        job_number, id
      limit least(greatest(coalesce(p_limit, 50), 1), 50)
    ))
  else (
    with candidates as (
      select job.id, job.job_number as number, job.title
      from public.jobs job
      where p_kind = 'job' and job.organization_id = p_organization_id
      union all
      select project.id, project.project_number, project.name
      from public.projects project
      where p_kind = 'project' and project.organization_id = p_organization_id
    ), matching as materialized (
      select candidates.*,
        coalesce(number !~ '^[A-Z]+-[0-9]{4}-[0-9]+$', true) as number_unmatched,
        substring(number from '^([A-Z]+)-[0-9]{4}-[0-9]+$') as number_prefix,
        substring(number from '^[A-Z]+-([0-9]{4})-[0-9]+$')::integer as number_year,
        substring(number from '^[A-Z]+-[0-9]{4}-([0-9]+)$')::numeric as number_sequence
      from candidates
      where coalesce(p_search, '') = ''
        or strpos(lower(concat_ws(' ', number, title)), lower(p_search)) > 0
    ), choices as (
      select * from matching
      order by number_unmatched, number_prefix, number_year, number_sequence, number, id
      limit least(greatest(coalesce(p_limit, 50), 1), 50)
    ) select coalesce(jsonb_agg(
      jsonb_build_object('id', id, 'number', number, 'title', title)
      order by number_unmatched, number_prefix, number_year, number_sequence, number, id), '[]')
    from choices
  ) end;
$$;
