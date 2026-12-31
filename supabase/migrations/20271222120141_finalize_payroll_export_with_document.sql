-- Publish the ZIP and release its purge entry in the same transaction.
-- Keep the signature and service-only grants for rollback.
create or replace function public.finalize_payroll_export(
  p_actor_id uuid, p_organization_id uuid, p_export_id uuid, p_document_id uuid,
  p_zip_sha256 text, p_size_bytes bigint, p_operation_id uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  export_record public.payroll_exports%rowtype;
  v_date text;
  v_path text;
  v_name text;
begin
  if not app_private.is_p1_23_org_manager(p_organization_id, p_actor_id) then raise exception 'forbidden'; end if;
  select * into export_record from public.payroll_exports where id = p_export_id and organization_id = p_organization_id for update;
  if not found then raise exception 'export_not_found'; end if;
  if export_record.state = 'ready' then return p_export_id; end if;
  if export_record.state <> 'generating' then raise exception 'invalid_export_state'; end if;

  -- The previous release passes the id of the document it already inserted.
  if p_document_id is null then
    select to_char(period_start_date, 'YYYY-MM-DD') into strict v_date
    from public.time_periods where organization_id = p_organization_id and id = export_record.period_id;
    v_path := p_organization_id || '/lohnexporte/' || v_date || '/' || p_export_id || '.zip';
    v_name := 'Lohnexport-' || v_date || '.zip';

    -- claim_storage_purge skips a locked row and increments attempts before
    -- handing a key to storage. Once claimed or gone, the ZIP is unsafe to publish.
    delete from public.storage_purge_queue
    where organization_id = p_organization_id and storage_path = v_path and attempts = 0;
    if not found then raise exception 'export_file_unavailable'; end if;

    insert into public.documents (
      organization_id, storage_path, original_file_name, display_name, mime_type, size_bytes, uploaded_by, metadata
    ) values (
      p_organization_id, v_path, v_name, v_name, 'application/zip', p_size_bytes, p_actor_id,
      jsonb_build_object('kind', 'payroll_export', 'exportId', p_export_id, 'sha256', p_zip_sha256)
    ) returning id into p_document_id;
  end if;

  update public.payroll_exports set state = 'ready', document_id = p_document_id,
    zip_sha256 = p_zip_sha256, size_bytes = p_size_bytes, ready_at = now(), updated_at = now()
    where id = p_export_id;
  if export_record.supersedes_export_id is not null then
    update public.payroll_exports set state = 'superseded', updated_at = now()
      where id = export_record.supersedes_export_id and state = 'ready';
  end if;
  insert into public.payroll_export_events (organization_id, export_id, event_type, operation_id, actor_id,
    event_payload) values (p_organization_id, p_export_id, 'ready', p_operation_id, p_actor_id,
      jsonb_build_object('document_id', p_document_id, 'zip_sha256', p_zip_sha256, 'size_bytes', p_size_bytes));
  return p_export_id;
end;
$$;
