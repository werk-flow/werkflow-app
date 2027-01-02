-- @destructive: after release d27943a0454a: old writes default to false and only the void RPC sets the flag.
alter table public.work_artifacts
  add column voided_as_draft boolean not null default false,
  add constraint work_artifacts_voided_as_draft_check check (not voided_as_draft or status = 'voided') not valid;

-- Only the current revision counts. A later withdrawal returned it to draft; at one
-- same instant the withdrawal wins, which keeps the record private.
update public.work_artifacts artifact
set voided_as_draft = true
where artifact.status = 'voided'
  and (
    select action.action_type from public.work_artifact_actions action
    where action.revision_id = artifact.current_revision_id
      and action.action_type in ('review_requested', 'review_withdrawn')
    order by action.created_at desc, (action.action_type = 'review_withdrawn') desc
    limit 1
  ) is distinct from 'review_requested';

create or replace function public.void_work_artifact(
  p_organization_id uuid,
  p_actor_id uuid,
  p_artifact_id uuid,
  p_action_id uuid,
  p_expected_version bigint,
  p_reason text
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_artifact public.work_artifacts%rowtype;
  v_existing public.work_artifact_actions%rowtype;
  v_version bigint;
begin
  select * into v_existing from public.work_artifact_actions action where action.id = p_action_id;
  if found then
    if v_existing.artifact_id <> p_artifact_id or v_existing.action_type <> 'voided'
    then raise exception 'work_artifact_action_idempotency_conflict'; end if;
    select * into v_artifact from public.work_artifacts artifact where artifact.id = p_artifact_id;
    return jsonb_build_object('actionId', p_action_id, 'version', v_artifact.version,
      'status', v_artifact.status, 'duplicate', true);
  end if;

  select * into v_artifact from public.work_artifacts artifact
  where artifact.id = p_artifact_id and artifact.organization_id = p_organization_id for update;
  if not found then raise exception 'work_artifact_not_found'; end if;
  if v_artifact.version is distinct from p_expected_version then raise exception 'work_artifact_stale_version'; end if;
  if not app_private.can_access_work_artifact_target(
    p_organization_id, v_artifact.job_id, v_artifact.project_id, p_actor_id
  ) then raise exception 'work_artifact_not_authorized'; end if;
  if not app_private.is_work_artifact_manager(p_organization_id, p_actor_id)
    and (v_artifact.status <> 'draft' or v_artifact.created_by <> p_actor_id
      or exists (select 1 from public.work_artifact_actions action where action.artifact_id = p_artifact_id))
  then raise exception 'work_artifact_void_not_authorized'; end if;

  v_version := v_artifact.version + 1;
  insert into public.work_artifact_actions (
    id, organization_id, artifact_id, revision_id, action_type, reason, created_by
  ) values (
    p_action_id, p_organization_id, p_artifact_id, v_artifact.current_revision_id,
    'voided', btrim(p_reason), p_actor_id
  );
  update public.work_artifacts set status = 'voided', voided_at = now(), voided_by = p_actor_id,
    voided_as_draft = (v_artifact.status = 'draft'),
    void_reason = btrim(p_reason), version = v_version, updated_at = now()
  where id = p_artifact_id;
  return jsonb_build_object('actionId', p_action_id, 'version', v_version,
    'status', 'voided', 'duplicate', false);
end;
$$;

create or replace function app_private.can_access_work_artifact(
  p_artifact_id uuid,
  p_user_id uuid
)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.work_artifacts artifact
    where artifact.id = p_artifact_id
      and app_private.can_access_work_artifact_target(
        artifact.organization_id, artifact.job_id, artifact.project_id, p_user_id
      )
      and (
        (artifact.status <> 'draft' and not artifact.voided_as_draft)
        or app_private.is_work_artifact_manager(artifact.organization_id, p_user_id)
        or not exists (
          select 1 from public.work_artifact_revisions revision
          where revision.id = artifact.current_revision_id
            and revision.visibility = 'internal_only' and revision.created_by <> p_user_id
        )
      )
  );
$$;

-- @destructive: after release d27943a0454a: only the server reads actions, with the service role.
alter policy "Managers or capturing actors can view work artifact actions"
  on public.work_artifact_actions
  using (
    app_private.is_work_artifact_manager(organization_id, (select auth.uid()))
    or (
      created_by = (select auth.uid())
      and organization_id in (select app_private.get_user_org_ids((select auth.uid())))
    )
    or app_private.can_access_work_artifact(artifact_id, (select auth.uid()))
  );

-- @destructive: after release d27943a0454a: the lead's review list already excludes voided records.
alter policy "Project leads can view the change records of their work"
  on public.work_artifacts
  using (
    kind = 'change_work'
    and status <> 'draft' and not voided_as_draft
    and app_private.is_work_lead(organization_id, job_id, project_id, (select auth.uid()))
  );
