-- A repeated registration answers its first invoice, also when the server reads the same file differently
-- since (werk-flow/werkflow-planning#1318).
--
-- Structured values, and none, follow from the file, so its hash stands for them in the compared request.
-- Values somebody typed or accepted from a proposal stay in it, and so does a supplier the caller chose
-- beside structured values. Only this expression changes; the rest of the body is as it was.
-- Safe for the previous release: the signature, the rights and every refusal stay. A request without
-- values and one with typed values compare as before. A request with structured values recorded before
-- this migration holds the old comparison, so its retry is refused with attempt_changed.
create or replace function public.register_supplier_invoice(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_document_id uuid, p_storage_path text,
  p_content_hash text, p_value_source text default null, p_values jsonb default null,
  p_duplicate_of_ids uuid[] default '{}', p_duplicate_reason text default null
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
  v_id uuid := gen_random_uuid();
  v_document public.documents;
  v_date date;
  v_is_read constant boolean := coalesce(p_value_source = 'structured', false);
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'register_supplier_invoice',
    jsonb_build_array(p_document_id, p_storage_path, p_content_hash, case when not v_is_read then p_value_source end,
      case when not v_is_read then p_values
        when p_values ? 'supplier_id' then jsonb_build_object('supplier_id', p_values -> 'supplier_id') end,
      p_duplicate_of_ids, p_duplicate_reason));
  if not v_first then
    select e.supplier_invoice_id into strict v_id from public.supplier_invoice_events e
    where e.organization_id = p_organization_id and e.attempt_key = p_attempt_key;
    return v_id;
  end if;
  if p_content_hash is null or p_content_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid_input'; end if;
  select * into v_document from public.documents d
  where d.id = p_document_id and d.organization_id = p_organization_id and d.deleted_at is null for update;
  if not found then raise exception 'document_not_found'; end if;
  if v_document.storage_path is distinct from p_storage_path then raise exception 'document_changed'; end if;
  if v_document.filed_at is null then
    v_date := (jsonb_populate_record(null::public.supplier_invoice_revisions, p_values)).issue_date;
    if v_date is null or v_date not between date '1900-01-01'
      and ((clock_timestamp() at time zone 'Europe/Berlin')::date + interval '1 year')::date then
      v_date := v_document.document_date;
    end if;
    perform public.update_document_retention(p_actor_id, p_organization_id, p_document_id, v_date, 'ten_years');
    perform public.file_document(p_actor_id, p_organization_id, p_document_id);
  end if;
  perform app_private.write_supplier_invoice_version(p_actor_id, p_organization_id, v_id, 0, p_attempt_key,
    p_value_source, p_values, p_duplicate_of_ids, p_duplicate_reason, p_document_id, p_content_hash);
  return v_id;
exception when data_exception then raise exception 'invalid_input';
end $$;
revoke all on function public.register_supplier_invoice(uuid, uuid, uuid, uuid, text, text, text, jsonb, uuid[], text)
  from public, anon, authenticated;
grant execute on function public.register_supplier_invoice(uuid, uuid, uuid, uuid, text, text, text, jsonb, uuid[], text)
  to service_role;
