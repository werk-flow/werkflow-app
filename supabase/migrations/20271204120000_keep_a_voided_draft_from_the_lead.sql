-- A Projektleitung reads the Regie- und Änderungsnachweise of their work through
-- the Data API once submitted, never a draft (docs/features/jobs-and-projects.md).
-- The policy of 20271003120000 admitted every status but `draft`, so a draft its
-- author or the office voided before anyone submitted it reached the lead too.
-- A voided Nachweis now reaches the lead only when it was sent to review once.

-- Whether the Arbeitsnachweis was ever sent to review. A definer, because the
-- lead reads no action row of work they are not assigned to.
create function app_private.work_artifact_was_submitted(p_organization_id uuid, p_artifact_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.work_artifact_actions action
    where action.organization_id = p_organization_id
      and action.artifact_id = p_artifact_id
      and action.action_type = 'review_requested'
  );
$$;
revoke all on function app_private.work_artifact_was_submitted(uuid, uuid) from public, anon;
grant execute on function app_private.work_artifact_was_submitted(uuid, uuid) to authenticated;

-- @destructive: after release 19dbd4c34: the deployed build reads no change record through this policy; it only narrows the lead's Data API read to what the product baseline allows
alter policy "Project leads can view the change records of their work"
on public.work_artifacts
using (
  kind = 'change_work'
  and status <> 'draft'
  and (status <> 'voided' or app_private.work_artifact_was_submitted(organization_id, id))
  and app_private.is_work_lead(organization_id, job_id, project_id, (select auth.uid()))
);
