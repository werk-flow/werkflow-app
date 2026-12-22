-- Job and project assignments share the rule in lib/documents/field-access.ts.
-- A filed Lieferschein carries a retention class for the goods receipt.
create or replace function app_private.can_access_document(p_document_id uuid, p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.personnel_documents protected
    where protected.document_id = p_document_id
      and app_private.can_access_personnel_document(protected.id, p_user_id)
  ) or exists (
    select 1 from public.documents document
    where document.id = p_document_id and document.deleted_at is null
      and not exists (
        select 1 from public.personnel_documents protected where protected.document_id = document.id
      )
      and app_private.is_document_manager(document.organization_id, p_user_id)
  ) or exists (
    select 1
    from public.documents document
    where document.id = p_document_id and document.deleted_at is null
      and not exists (
        select 1 from public.personnel_documents protected where protected.document_id = document.id
      )
      and app_private.p1_24_has_effective_access(document.organization_id, p_user_id)
      and (
        document.uploaded_by = p_user_id
        or (document.category not in ('invoice', 'offer', 'contract') and (
          document.retention_class is null or exists (
            select 1 from public.inventory_goods_receipt_originals original
            where original.document_id = document.id and original.organization_id = document.organization_id
          )
        ))
      )
      and (
        exists (
          select 1 from public.document_links link
          join public.jobs job on job.organization_id = document.organization_id
            and (job.id = link.job_id or job.project_id = link.project_id)
          join public.job_assignments assignment on assignment.job_id = job.id
            and assignment.organization_id = document.organization_id
          where link.document_id = document.id and link.organization_id = document.organization_id
            and assignment.user_id = p_user_id
        ) or exists (
          select 1 from public.work_artifact_revision_documents relation
          join public.work_artifact_revisions revision on revision.id = relation.revision_id
          join public.work_artifacts artifact on artifact.id = revision.artifact_id
          where relation.document_id = document.id and artifact.organization_id = document.organization_id
            and app_private.can_access_work_artifact_target(
              artifact.organization_id, artifact.job_id, artifact.project_id, p_user_id
            )
        )
      )
  ) or exists (
    select 1
    from public.documents document
    join public.document_links link on link.document_id = document.id
      and link.organization_id = document.organization_id
    join public.installed_equipment equipment on equipment.id = link.equipment_id
      and equipment.organization_id = document.organization_id
    join public.installed_equipment_work_links work_link on work_link.equipment_id = equipment.id
      and work_link.organization_id = document.organization_id
    join public.job_assignments assignment on assignment.job_id = work_link.job_id
      and assignment.organization_id = document.organization_id
    where document.id = p_document_id and document.deleted_at is null
      and link.equipment_id is not null and equipment.voided_at is null
      and work_link.job_id is not null and assignment.user_id = p_user_id
      and document.category not in ('invoice', 'offer', 'contract')
      and document.retention_class is null
      and not exists (
        select 1 from public.personnel_documents protected where protected.document_id = document.id
      )
      and not exists (
        select 1 from public.document_links office_link
        where office_link.document_id = document.id
          and (office_link.request_id is not null
            or office_link.maintenance_coverage_id is not null
            or office_link.employee_id is not null)
      )
      and app_private.p1_24_has_effective_access(document.organization_id, p_user_id)
  );
$$;

create or replace function public.link_work_artifact_document(
  p_organization_id uuid,
  p_actor_id uuid,
  p_artifact_id uuid,
  p_revision_id uuid,
  p_link_id uuid,
  p_expected_version bigint,
  p_document_id uuid,
  p_relation public.work_artifact_document_relation,
  p_description text,
  p_renderer_version text,
  p_content_hash text
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_artifact public.work_artifacts%rowtype;
  v_existing public.work_artifact_revision_documents%rowtype;
  v_version bigint;
begin
  select * into v_existing from public.work_artifact_revision_documents relation
  where relation.id = p_link_id;
  if found then
    if v_existing.revision_id <> p_revision_id or v_existing.document_id <> p_document_id
      or v_existing.relation <> p_relation then
      raise exception 'work_artifact_document_idempotency_conflict';
    end if;
    select * into v_artifact from public.work_artifacts artifact where artifact.id = p_artifact_id;
    return jsonb_build_object('linkId', p_link_id, 'version', v_artifact.version, 'duplicate', true);
  end if;
  select * into v_artifact from public.work_artifacts artifact
  where artifact.id = p_artifact_id and artifact.organization_id = p_organization_id for update;
  if not found then raise exception 'work_artifact_not_found'; end if;
  if v_artifact.status = 'voided' then raise exception 'work_artifact_is_voided'; end if;
  if v_artifact.version is distinct from p_expected_version then raise exception 'work_artifact_stale_version'; end if;
  if v_artifact.current_revision_id is distinct from p_revision_id then
    raise exception 'work_artifact_relation_requires_current_revision';
  end if;
  if not app_private.can_access_work_artifact_target(
    p_organization_id, v_artifact.job_id, v_artifact.project_id, p_actor_id
  ) then raise exception 'work_artifact_not_authorized'; end if;
  if not app_private.can_access_document(p_document_id, p_actor_id) then
    raise exception 'work_artifact_not_authorized';
  end if;
  insert into public.work_artifact_revision_documents (
    id, organization_id, revision_id, document_id, relation, description,
    renderer_version, content_hash, created_by
  ) values (
    p_link_id, p_organization_id, p_revision_id, p_document_id, p_relation,
    nullif(btrim(p_description), ''), nullif(btrim(p_renderer_version), ''),
    nullif(btrim(p_content_hash), ''), p_actor_id
  );
  v_version := v_artifact.version + 1;
  update public.work_artifacts set version = v_version, updated_at = now() where id = p_artifact_id;
  return jsonb_build_object('linkId', p_link_id, 'version', v_version, 'duplicate', false);
end;
$$;
