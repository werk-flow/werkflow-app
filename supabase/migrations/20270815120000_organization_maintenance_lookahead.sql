-- Keep the existing settings row as the published root. A missing row uses 14 days.
alter table public.organization_settings
  add column maintenance_lookahead_days integer not null default 14;
-- @destructive: after release 7a6be1e7d6f0d90c39e5a47f0ff57d0b39b8a31a: the constraint binds only a new column; that build never writes it, and its inserts take the valid default
alter table public.organization_settings
  add constraint organization_settings_maintenance_lookahead_bounds
    check (maintenance_lookahead_days between 1 and 90) not valid;

-- Serialize saves, including the first settings-row insert.
create or replace function public.update_maintenance_lookahead(
  p_organization_id uuid, p_actor_id uuid, p_lookahead_days integer
) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  perform 1 from public.organizations organization
  where organization.id = p_organization_id for update;
  if not found then raise exception 'org_not_found'; end if;
  if not exists (
    select 1 from public.organization_members member
    where member.organization_id = p_organization_id and member.user_id = p_actor_id
      and member.role = 'admin'
      and app_private.p1_24_has_effective_access(member.organization_id, member.user_id)
  ) then raise exception 'not_authorized'; end if;
  if p_lookahead_days is null or p_lookahead_days not between 1 and 90 then
    raise exception 'invalid_input';
  end if;
  insert into public.organization_settings (organization_id, maintenance_lookahead_days)
  values (p_organization_id, p_lookahead_days)
  on conflict (organization_id) do update set
    maintenance_lookahead_days = excluded.maintenance_lookahead_days,
    updated_at = now()
  where public.organization_settings.maintenance_lookahead_days is distinct from excluded.maintenance_lookahead_days;
end;
$$;
revoke all on function public.update_maintenance_lookahead(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.update_maintenance_lookahead(uuid, uuid, integer) to service_role;

-- Both builds use one candidate query, with independent window limits.
create function app_private.maintenance_attention_candidates(
  p_organization_id uuid, p_limit integer, p_lookahead_days integer
) returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce((
      select jsonb_agg(to_jsonb(due_item) order by due_item.due_date, due_item.id)
      from (
        select
          due.id, due.due_date, plan.plan_number,
          (
            select site.name
            from public.client_sites site
            where site.id = plan.site_id and site.organization_id = p_organization_id
          ) as site_name,
          coalesce((
            select jsonb_agg(equipment.name order by equipment.name, equipment.id)
            from public.maintenance_plan_revision_equipment link
            join public.installed_equipment equipment
              on equipment.id = link.equipment_id and equipment.organization_id = p_organization_id
            where link.maintenance_plan_revision_id = due.maintenance_plan_revision_id
              and link.organization_id = p_organization_id
              and equipment.archived_at is null
              and equipment.voided_at is null
          ), '[]'::jsonb) as equipment_names
        from public.maintenance_due_work due
        join public.maintenance_plans plan
          on plan.id = due.maintenance_plan_id and plan.organization_id = p_organization_id
        where due.organization_id = p_organization_id
          and due.status = 'open'
          and due.due_date <= (now() at time zone 'Europe/Berlin')::date + p_lookahead_days + 1
        order by due.due_date, due.id
        limit p_limit + 1
      ) due_item
    ), '[]'::jsonb);
$$;
revoke all on function app_private.maintenance_attention_candidates(uuid,integer,integer) from public, anon, authenticated;
grant execute on function app_private.maintenance_attention_candidates(uuid,integer,integer) to service_role;

-- Keep the legacy candidates unchanged for Instant Rollback. New builds use
-- the configured array, so neither window overflows because of the other.
create or replace function public.read_manager_attention_sets(p_organization_id uuid, p_limit integer)
returns jsonb
language sql
stable
security invoker
set search_path to ''
as $$
  select jsonb_build_object(
    'maintenance_lookahead_days', coalesce((
      select settings.maintenance_lookahead_days from public.organization_settings settings
      where settings.organization_id = p_organization_id
    ), 14),
    'requests', coalesce((
      select jsonb_agg(to_jsonb(open_request) order by open_request.received_at, open_request.id)
      from (
        select
          request.id, request.request_number, request.summary, request.status, request.urgency,
          request.assigned_to, request.received_at, request.callback_due_at,
          coalesce(request.callback_due_at < now(), false) as callback_overdue,
          exists (
            select 1 from public.organization_members member
            where member.organization_id = p_organization_id
              and member.user_id = request.assigned_to
              and member.role in ('admin', 'buero')
              -- A suspended or ended manager keeps the membership row but cannot act.
              and app_private.p1_24_has_effective_access(member.organization_id, member.user_id)
          ) as owner_is_manager
        from public.client_requests request
        where request.organization_id = p_organization_id
          and request.status in ('offen', 'in_klaerung')
        order by request.received_at, request.id
        limit p_limit + 1
      ) open_request
    ), '[]'::jsonb),
    'access_proposals', coalesce((
      select jsonb_agg(to_jsonb(open_proposal) order by open_proposal.proposed_at, open_proposal.id)
      from (
        select
          proposal.id, proposal.job_id, proposal.site_id, proposal.proposed_by, proposal.proposed_at
        from public.site_access_proposals proposal
        where proposal.organization_id = p_organization_id
          and proposal.status = 'open'
        order by proposal.proposed_at, proposal.id
        limit p_limit + 1
      ) open_proposal
    ), '[]'::jsonb),
    'overdue_jobs', coalesce((
      select jsonb_agg(to_jsonb(overdue_job) order by overdue_job.created_at, overdue_job.id)
      from (
        select
          job.id, job.job_number, job.title, job.project_id, job.created_at,
          timed.last_timed_end, all_day.last_all_day_end,
          (
            select case when project.organization_id = p_organization_id then project.project_number end
            from public.projects project
            where project.id = job.project_id
          ) as project_number
        from public.jobs job
        cross join lateral (
          select max(visit.end_at) filter (where visit.organization_id = p_organization_id) as last_timed_end
          from public.planning_occurrences visit
          where visit.job_id = job.id and visit.start_at is not null and visit.status = 'scheduled'
        ) timed
        cross join lateral (
          select max(visit.end_date_exclusive) filter (where visit.organization_id = p_organization_id)
            as last_all_day_end
          from public.planning_occurrences visit
          where visit.job_id = job.id and visit.start_date is not null and visit.status = 'scheduled'
        ) all_day
        where job.organization_id = p_organization_id
          and job.status in ('nicht_bearbeitet', 'in_bearbeitung')
          and job.execution_state is distinct from 'cancelled'
          and (timed.last_timed_end is not null or all_day.last_all_day_end is not null)
          -- No scheduled visit is still running or ahead.
          and coalesce(timed.last_timed_end <= now(), true)
          and coalesce(all_day.last_all_day_end <= (now() at time zone 'Europe/Berlin')::date, true)
        order by job.created_at, job.id
        limit p_limit + 1
      ) overdue_job
    ), '[]'::jsonb),
    'due_maintenance', app_private.maintenance_attention_candidates(p_organization_id, p_limit, 14),
    'configured_due_maintenance', app_private.maintenance_attention_candidates(
      p_organization_id, p_limit, coalesce((
        select settings.maintenance_lookahead_days from public.organization_settings settings
        where settings.organization_id = p_organization_id
      ), 14)
    )
  );
$$;
revoke all on function public.read_manager_attention_sets(uuid, integer) from public, anon, authenticated;
grant execute on function public.read_manager_attention_sets(uuid, integer) to service_role;
