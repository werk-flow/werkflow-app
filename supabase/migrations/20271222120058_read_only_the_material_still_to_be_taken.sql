-- /inventar read every material line the company ever planned, with its job and its project, although a
-- line that was taken in full adds nothing to what is still open (werk-flow/werkflow-planning#1355).
--
-- The read now passes only lines of which something is left. A finished job may leave material that nobody
-- took, and that still counts, so the job of such a line decides whether it was cancelled. A lookup per
-- line would cost more than the old read as soon as old jobs leave material behind: a SQL function is
-- planned without its values, so the planner expects a few lines and searches the jobs once for each.
-- The cancelled jobs are therefore read once, as one set.
--
-- The answers stay the same with one exception: an item with nothing left has no row instead of one with 0.
-- supabase/tests/inventory_pagination.sql compares both functions, hot_read_volume.sql holds the cost.

-- A job's lines arise together, so in this order the entries newer than the last vacuum share table pages.
create index job_material_lines_open_idx on public.job_material_lines (organization_id, job_id)
  include (id, item_id, project_id, planned_quantity, taken_quantity)
  where planned_quantity > taken_quantity and status <> 'cancelled';
create index jobs_cancelled_idx on public.jobs (organization_id, id) where execution_state = 'cancelled';

-- Same signature, security and grants. The reservations are the only join. A nested loop would compare each
-- open line with each reservation, and the planner chose it whenever it expected few lines.
create or replace function public.read_inventory_open_material_demand(
  p_organization_id uuid,
  p_item_ids uuid[] default null
)
returns table(item_id uuid, quantity numeric, unreserved_quantity numeric)
language sql stable security invoker set search_path = '' set enable_nestloop = off as $$
  select line.item_id, sum(line.planned_quantity - line.taken_quantity),
    sum(greatest(0, line.planned_quantity - line.taken_quantity - coalesce(held.quantity, 0)))
  from public.job_material_lines line
  left join (
    select reservation.job_material_line_id, sum(reservation.quantity) as quantity
    from public.inventory_reservations reservation
    where reservation.organization_id = p_organization_id
    group by reservation.job_material_line_id
  ) held on held.job_material_line_id = line.id
  where line.organization_id = p_organization_id and line.status <> 'cancelled'
    and line.planned_quantity > line.taken_quantity
    and (p_item_ids is null or line.item_id = any(p_item_ids))
    -- A line without a job belongs to its project, whose state decides.
    and case when line.job_id is null
      then app_private.resolve_project_execution_state((
        select project.id from public.projects project
        where project.id = line.project_id and project.organization_id = p_organization_id
      )) is distinct from 'cancelled'::public.work_execution_state
      else line.job_id not in (
        select job.id from public.jobs job
        where job.organization_id = p_organization_id and job.execution_state = 'cancelled'
      ) end
  group by line.item_id;
$$;
