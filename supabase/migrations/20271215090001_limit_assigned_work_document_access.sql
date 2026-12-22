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
      and exists (
        select 1 from public.document_links link
        join public.jobs job on job.organization_id = document.organization_id
          and (job.id = link.job_id or job.project_id = link.project_id)
        join public.job_assignments assignment on assignment.job_id = job.id
          and assignment.organization_id = document.organization_id
        where link.document_id = document.id and link.organization_id = document.organization_id
          and assignment.user_id = p_user_id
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
  ) or exists (
    select 1
    from public.documents document
    join public.work_artifact_revision_documents relation on relation.document_id = document.id
    join public.work_artifact_revisions revision on revision.id = relation.revision_id
    join public.work_artifacts artifact on artifact.id = revision.artifact_id
    where document.id = p_document_id and document.deleted_at is null
      and not exists (
        select 1 from public.personnel_documents protected where protected.document_id = document.id
      )
      and app_private.p1_24_has_effective_access(document.organization_id, p_user_id)
      and app_private.can_access_work_artifact_target(
        artifact.organization_id, artifact.job_id, artifact.project_id, p_user_id
      )
  );
$$;
