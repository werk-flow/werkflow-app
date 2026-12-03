-- „Annahme erfassen“ may attach the signed copy or the customer's email as a
-- document (werk-flow/werkflow-planning#663, E2a K9c).
--
-- 1. offer_acceptance_documents: at most one document per recorded Annahme,
--    frozen like the Annahme itself.
-- 2. accept_offer_with_document: the office's one call. It records the
--    Annahme through accept_offer and, with a document, registers the file the
--    server copied from the browser's upload in the same transaction: category
--    contract, the ten-year class, the Annahme's day as its document date,
--    under the first free name of the library root, linked to the offer and
--    its customer and to nothing else, then files it. A replay of the Annahme
--    registers nothing, so the server discards its copy. An Annahme without a
--    document stays valid.
-- 3. guard_offer_revision_links also keeps the attached document and every
--    library copy of it from any further link, so no job or project link
--    opens it to that work's employees.
-- 4. get_offer_decisions names each Annahme's document.
--
-- Division of work: lib/offers/decision-actions.ts establishes identity, the
-- manager role and the organization, recomputes the upload's key from the
-- session, copies it to a key of its own and checks its size; accept_offer
-- checks the actor again under the access lock.
--
-- Expand-only: a new table and a new function; a trigger function and a read
-- replaced, the read with a key an older build ignores. accept_offer stays for
-- the previous build.
--
-- Prevention: Tier 1 (the guard, the ledger guard, no client grant), Tier 2
-- supabase/tests/offer_acceptance_document.sql.

-- 1. The attached documents.
create table public.offer_acceptance_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  acceptance_id uuid not null,
  document_id uuid not null,
  created_at timestamptz not null default now(),
  constraint offer_acceptance_documents_acceptance_fk foreign key (acceptance_id, organization_id)
    references public.offer_acceptances (id, organization_id) on delete cascade,
  constraint offer_acceptance_documents_document_fk foreign key (document_id, organization_id)
    references public.documents (id, organization_id),
  -- One document per Annahme; the key also serves the foreign key's lookup.
  constraint offer_acceptance_documents_acceptance_unique unique (acceptance_id, organization_id),
  constraint offer_acceptance_documents_document_unique unique (document_id)
);

create index offer_acceptance_documents_organization_id_fk_idx
  on public.offer_acceptance_documents (organization_id);
create index offer_acceptance_documents_document_idx
  on public.offer_acceptance_documents (document_id, organization_id);

-- The server reads and writes them, as it does the Annahmen; no signed-in role reads a row.
alter table public.offer_acceptance_documents enable row level security;
revoke all on table public.offer_acceptance_documents from public, anon, authenticated, service_role;
grant select, insert on table public.offer_acceptance_documents to service_role;

-- No update, no delete: only a foreign key's cascade passes.
create trigger guard_event_ledger_history before update or delete on public.offer_acceptance_documents
  for each row execute function app_private.guard_event_ledger_history();

-- 2. accept_offer's arguments, and p_document: null, or the file the server
-- stored under its own document id, {documentId, storagePath, fileName,
-- mimeType, sizeBytes}. The answer is accept_offer's.
-- Refusals: those of accept_offer and file_document, and invalid_input for a
-- document outside the organization's key or without a name, type or size.
create function public.accept_offer_with_document(
  p_actor_id uuid,
  p_organization_id uuid,
  p_offer_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_revision integer,
  p_accepted_by_name text,
  p_accepted_on date,
  p_channel text,
  p_note text,
  p_chosen_options text[],
  p_totals jsonb,
  p_document jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_answer jsonb;
  v_document_id uuid;
  v_path text := p_document ->> 'storagePath';
  v_file_name text := btrim(coalesce(p_document ->> 'fileName', ''));
  v_name text;
  v_counter integer := 1;
  v_constraint text;
  v_client_id uuid;
begin
  if p_document is not null and (
    jsonb_typeof(p_document) is distinct from 'object'
    or coalesce(p_document ->> 'documentId', '') !~ '^[0-9a-f-]{36}$'
    or v_file_name = '' or char_length(v_file_name) > 255
    or btrim(coalesce(p_document ->> 'mimeType', '')) = ''
    or jsonb_typeof(p_document -> 'sizeBytes') is distinct from 'number'
    or (p_document ->> 'sizeBytes')::bigint <= 0
  ) then
    raise exception 'invalid_input';
  end if;
  v_answer := public.accept_offer(p_actor_id, p_organization_id, p_offer_id, p_expected_version,
    p_attempt_key, p_revision, p_accepted_by_name, p_accepted_on, p_channel, p_note, p_chosen_options,
    p_totals);
  if p_document is null or (v_answer ->> 'replay')::boolean then
    return v_answer;
  end if;

  v_document_id := (p_document ->> 'documentId')::uuid;
  if v_path is null or v_path not like p_organization_id::text || '/' || v_document_id::text || '/%' then
    raise exception 'invalid_input';
  end if;
  select offer.client_id into v_client_id from public.offers offer
  where offer.organization_id = p_organization_id and offer.id = p_offer_id;

  -- The file lands in the library root, where an active name is unique: the
  -- first free `name (n).ext`, as a sent revision's PDF is named
  -- (20270601090000), also when another upload takes the name meanwhile.
  v_name := v_file_name;
  loop
    if not exists (
      select 1 from public.documents document
      where document.organization_id = p_organization_id and document.folder_id is null
        and document.deleted_at is null and lower(btrim(document.display_name)) = lower(v_name)
    ) then
      begin
        insert into public.documents (
          id, organization_id, folder_id, storage_bucket, storage_path, original_file_name, display_name,
          category, mime_type, size_bytes, uploaded_by, document_date, retention_class, metadata
        ) values (
          v_document_id, p_organization_id, null, 'organization-documents', v_path, v_file_name,
          v_name, 'contract', p_document ->> 'mimeType', (p_document ->> 'sizeBytes')::bigint, p_actor_id,
          p_accepted_on, 'ten_years',
          jsonb_build_object('offerId', p_offer_id, 'offerAcceptanceId', v_answer ->> 'acceptanceId')
        );
        exit;
      exception when unique_violation then
        get stacked diagnostics v_constraint = constraint_name;
        if v_constraint is distinct from 'documents_unique_active_folder_name_idx' then
          raise exception 'invalid_input';
        end if;
      end;
    end if;
    v_counter := v_counter + 1;
    v_name := case
      when v_file_name ~ '\.[^.]{1,10}$'
        then regexp_replace(v_file_name, '(\.[^.]{1,10})$', ' (' || v_counter || ')\1')
      else v_file_name || ' (' || v_counter || ')'
    end;
  end loop;
  insert into public.document_links (organization_id, document_id, offer_id, created_by)
  values (p_organization_id, v_document_id, p_offer_id, p_actor_id);
  insert into public.document_links (organization_id, document_id, client_id, created_by)
  values (p_organization_id, v_document_id, v_client_id, p_actor_id);
  insert into public.document_audit_events (
    organization_id, document_id, actor_id, event_type, event_payload
  ) values (
    p_organization_id, v_document_id, p_actor_id, 'uploaded',
    jsonb_build_object('source', 'offer_acceptance', 'offerId', p_offer_id,
      'acceptanceId', v_answer ->> 'acceptanceId', 'storagePath', v_path, 'clientId', v_client_id)
  );
  perform public.file_document(p_actor_id, p_organization_id, v_document_id);
  insert into public.offer_acceptance_documents (organization_id, acceptance_id, document_id)
  values (p_organization_id, (v_answer ->> 'acceptanceId')::uuid, v_document_id);
  return v_answer;
end;
$$;
revoke all on function public.accept_offer_with_document(
  uuid, uuid, uuid, integer, uuid, integer, text, date, text, text, text[], jsonb, jsonb
) from public, anon, authenticated;
grant execute on function public.accept_offer_with_document(
  uuid, uuid, uuid, integer, uuid, integer, text, date, text, text, text[], jsonb, jsonb
) to service_role;

-- 3. As in 20270601090000, and an Annahme's document or a library copy of it
-- refuses every further link the same way. accept_offer_with_document links
-- before it writes the offer_acceptance_documents row, so the refusal never
-- meets it.
create or replace function app_private.guard_offer_revision_links()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if tg_op = 'UPDATE' and new.document_id = old.document_id
    and (new.job_id is null or new.job_id is not distinct from old.job_id)
    and (new.project_id is null or new.project_id is not distinct from old.project_id)
    and (new.client_id is null or new.client_id is not distinct from old.client_id)
    and (new.employee_id is null or new.employee_id is not distinct from old.employee_id)
    and (new.request_id is null or new.request_id is not distinct from old.request_id)
    and (new.equipment_id is null or new.equipment_id is not distinct from old.equipment_id)
    and (new.service_case_id is null or new.service_case_id is not distinct from old.service_case_id)
    and (new.maintenance_coverage_id is null
      or new.maintenance_coverage_id is not distinct from old.maintenance_coverage_id)
    and (new.offer_id is null or new.offer_id is not distinct from old.offer_id)
  then
    return new;
  end if;
  -- The PDF itself, or a library copy of it: both copy paths carry the
  -- source's metadata, which names the offer and revision on every copy of a
  -- copy, also once an intermediate copy is deleted.
  if exists (
    select 1 from public.offer_revisions revision
    where revision.organization_id = new.organization_id
      and (revision.document_id = new.document_id or exists (
        select 1 from public.documents document
        where document.id = new.document_id and document.organization_id = new.organization_id
          and document.metadata ->> 'offerId' = revision.offer_id::text
          and document.metadata ->> 'revision' = revision.revision::text))
  ) or exists (
    select 1 from public.offer_acceptance_documents attached
    where attached.organization_id = new.organization_id
      and (attached.document_id = new.document_id or exists (
        select 1 from public.documents document
        where document.id = new.document_id and document.organization_id = new.organization_id
          and document.metadata ->> 'offerAcceptanceId' = attached.acceptance_id::text))
  ) then
    raise exception 'document_is_offer_original';
  end if;
  return new;
end;
$$;
revoke all on function app_private.guard_offer_revision_links() from public, anon, authenticated, service_role;

-- 4. As in 20270701120000, and each Annahme's document with its name.
create or replace function public.get_offer_decisions(p_organization_id uuid, p_offer_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'acceptances', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', acceptance.id,
        'revision', acceptance.revision,
        'acceptedByName', acceptance.accepted_by_name,
        'acceptedOn', acceptance.accepted_on,
        'channel', acceptance.channel,
        'note', acceptance.note,
        'chosenOptions', to_jsonb(acceptance.chosen_options),
        'scope', acceptance.scope,
        'netCents', acceptance.net_cents,
        'taxCents', acceptance.tax_cents,
        'grossCents', acceptance.gross_cents,
        'validUntil', revision.valid_until,
        'recordedAt', acceptance.created_at,
        'recordedBy', (select jsonb_build_object('firstName', profile.first_name,
            'lastName', profile.last_name, 'email', profile.email)
          from public.profiles profile where profile.id = acceptance.recorded_by),
        'document', (select jsonb_build_object('id', document.id, 'name', document.display_name)
          from public.offer_acceptance_documents attached
          join public.documents document
            on document.organization_id = p_organization_id and document.id = attached.document_id
          where attached.organization_id = p_organization_id and attached.acceptance_id = acceptance.id),
        'withdrawal', (select jsonb_build_object('reason', withdrawal.reason, 'withdrawnAt', withdrawal.created_at,
            'withdrawnBy', (select jsonb_build_object('firstName', profile.first_name,
                'lastName', profile.last_name, 'email', profile.email)
              from public.profiles profile where profile.id = withdrawal.withdrawn_by))
          from public.offer_acceptance_withdrawals withdrawal
          where withdrawal.organization_id = p_organization_id and withdrawal.acceptance_id = acceptance.id)
      ) order by exists (
          select 1 from public.offer_acceptance_withdrawals withdrawal
          where withdrawal.organization_id = p_organization_id and withdrawal.acceptance_id = acceptance.id
        ), acceptance.created_at desc), '[]'::jsonb)
      from public.offer_acceptances acceptance
      join public.offer_revisions revision
        on revision.organization_id = p_organization_id and revision.offer_id = acceptance.offer_id
        and revision.revision = acceptance.revision
      where acceptance.organization_id = p_organization_id and acceptance.offer_id = p_offer_id
    ),
    'closing', (
      select jsonb_build_object('outcome', event.status, 'revision', (event.payload ->> 'revision')::integer,
        'reason', event.payload ->> 'reason', 'recordedAt', event.created_at,
        'recordedBy', (select jsonb_build_object('firstName', profile.first_name,
            'lastName', profile.last_name, 'email', profile.email)
          from public.profiles profile where profile.id = event.actor_id))
      from public.offer_events event
      join public.offers offer on offer.id = event.offer_id and offer.organization_id = p_organization_id
      where event.organization_id = p_organization_id and event.offer_id = p_offer_id
        and event.event_type in ('rejected', 'withdrawn') and event.status = offer.status
      order by event.version desc
      limit 1
    ));
$$;
revoke all on function public.get_offer_decisions(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_offer_decisions(uuid, uuid) to service_role;
