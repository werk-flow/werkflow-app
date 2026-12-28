-- The office deletes a case of „Fotos vor der Fahrt“ that was sent, with its photos and its Anfrage, while nothing
-- came from it (werk-flow/werkflow-planning#1279).
--
-- 1. photo_case_deletion_blocker is the one rule for what keeps a case. The case page reads it, so it offers the
--    deletion or says why not, and delete_photo_case asks it again under its locks.
-- 2. delete_photo_case takes the Anfrage along when its caller says that it saw one. Each photo leaves through
--    permanently_delete_document, which writes the history and queues the files for the purge.
-- 3. A follow-up locks the Anfrage it names, so none can point to an Anfrage that is being deleted.
--
-- Prevention: Tier 1 (one transaction, one rule), Tier 2 supabase/tests/photo_cases.sql and
-- supabase/tests/photo_case_deletion_concurrency.sql.

-- What keeps the case: 'photo_case_has_work' when work came from its Anfrage, 'photo_case_in_use' when something else
-- hangs on the Anfrage or on a photo, null when the office may delete it. A case without an Anfrage has no such tie.
create function public.photo_case_deletion_blocker(p_organization_id uuid, p_case_id uuid)
returns text language plpgsql stable security invoker set search_path = '' as $$
declare
  v_request public.client_requests;
begin
  select request.* into v_request
  from public.photo_cases photo_case
  join public.client_requests request
    on request.id = photo_case.request_id and request.organization_id = photo_case.organization_id
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id;
  if not found then return null; end if;

  -- Every way from an Anfrage into work sets one of the two states; an offer can name an Anfrage that stays open.
  if v_request.status in ('umgewandelt', 'hinzugefuegt')
    or exists (select 1 from public.offers offer
      where offer.organization_id = p_organization_id and offer.request_id = v_request.id)
  then return 'photo_case_has_work'; end if;

  if exists (select 1 from public.client_follow_ups follow_up
      where follow_up.organization_id = p_organization_id
        and follow_up.source_type = 'request' and follow_up.source_id = v_request.id)
    -- A document of the Anfrage that is no photo of this case.
    or exists (select 1 from public.document_links link
      join public.documents document
        on document.id = link.document_id and document.organization_id = link.organization_id
      where link.organization_id = p_organization_id and link.request_id = v_request.id
        and document.deleted_at is null
        and not exists (select 1 from public.photo_case_files file
          where file.organization_id = p_organization_id and file.case_id = p_case_id
            and file.document_id = link.document_id))
    -- A photo that also belongs elsewhere, that the office replaced, or that the business has to keep.
    or exists (select 1 from public.photo_case_files file
      join public.documents document
        on document.id = file.document_id and document.organization_id = file.organization_id
      where file.organization_id = p_organization_id and file.case_id = p_case_id
        and (document.filed_at is not null or document.current_version_number > 1
          or document.retention_ends_on >= (clock_timestamp() at time zone 'Europe/Berlin')::date
          or exists (select 1 from public.document_links link
            where link.organization_id = p_organization_id and link.document_id = document.id
              and link.request_id is distinct from v_request.id)))
  then return 'photo_case_in_use'; end if;
  return null;
end;
$$;
revoke all on function public.photo_case_deletion_blocker(uuid, uuid) from public, anon, authenticated;
grant execute on function public.photo_case_deletion_blocker(uuid, uuid) to service_role;

-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build does not know photo_cases, and the replacement keeps every parameter name and adds a trailing default, so each earlier call resolves to it and refuses a case with an Anfrage as before
drop function public.delete_photo_case(uuid, uuid, uuid);

-- Deletes a case with its links, codes and photos, and with its Anfrage when p_with_request says that the caller saw
-- one: a customer who sends while the office confirms loses nothing. A conversion locks the same Anfrage, so of two
-- people at once the first one wins and the other is refused.
-- Refusals: not_authorized, automation_not_released, photo_case_not_found, photo_case_has_request,
-- photo_case_has_work, photo_case_in_use.
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that release has no photo cases. Earlier three-argument calls still refuse a sent case because p_with_request defaults to false.
create function public.delete_photo_case(
  p_actor_id uuid, p_organization_id uuid, p_case_id uuid, p_with_request boolean default false
)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_request_id uuid;
  v_document_ids uuid[];
  v_document_id uuid;
  v_blocker text;
begin
  perform app_private.require_photo_case_actor(p_organization_id, p_actor_id);
  select photo_case.request_id into v_request_id from public.photo_cases photo_case
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id
  for update;
  if not found then raise exception 'photo_case_not_found'; end if;
  if v_request_id is not null and p_with_request is not true then raise exception 'photo_case_has_request'; end if;

  -- The Anfrage, then its photos: whoever makes work of them or links them elsewhere waits here or came first.
  perform 1 from public.client_requests request
  where request.organization_id = p_organization_id and request.id = v_request_id
  for update;
  -- An id first, then its row, as in permanently_delete_document. This is the lock of app_private.lock_document_id,
  -- which no role may execute, because definer functions reach it (security_boundaries.sql).
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('document_id:' || photo.document_id::text, 0))
  from (
    select file.document_id from public.photo_case_files file
    where file.organization_id = p_organization_id and file.case_id = p_case_id and file.document_id is not null
    order by file.document_id
  ) photo;
  v_document_ids := array(
    select document.id from public.documents document
    join public.photo_case_files file
      on file.document_id = document.id and file.organization_id = document.organization_id
    where document.organization_id = p_organization_id and file.case_id = p_case_id
    order by document.id
    for update of document
  );
  v_blocker := public.photo_case_deletion_blocker(p_organization_id, p_case_id);
  if v_blocker is not null then raise exception '%', v_blocker; end if;

  update public.documents document set deleted_at = now(), deleted_by = p_actor_id, delete_reason = 'user_deleted'
  where document.organization_id = p_organization_id and document.id = any (v_document_ids)
    and document.deleted_at is null;
  foreach v_document_id in array v_document_ids loop
    perform public.permanently_delete_document(p_actor_id, p_organization_id, v_document_id);
  end loop;
  delete from public.photo_cases photo_case
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id;
  delete from public.client_requests request
  where request.organization_id = p_organization_id and request.id = v_request_id;
end;
$$;
revoke all on function public.delete_photo_case(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.delete_photo_case(uuid, uuid, uuid, boolean) to service_role;

-- As before, except that a follow-up of an Anfrage locks it against its deletion (`for key share`).
create or replace function app_private.validate_client_follow_up_org()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.clients client
    where client.id = new.client_id
      and client.organization_id = new.organization_id
  ) then raise exception 'follow-up customer organization mismatch'; end if;
  if not exists (
    select 1 from public.organization_members member
    where member.organization_id = new.organization_id
      and member.user_id = new.owner_user_id
      and member.role in ('admin','buero')
  ) then raise exception 'follow-up owner must be an active admin or buero member'; end if;
  if new.source_type = 'contact' and not exists (
    select 1 from public.client_contacts contact
    where contact.id = new.source_id
      and contact.organization_id = new.organization_id
      and contact.client_id = new.client_id
  ) then raise exception 'follow-up contact source mismatch';
  elsif new.source_type = 'site' and not exists (
    select 1 from public.client_sites site
    where site.id = new.source_id
      and site.organization_id = new.organization_id
      and site.client_id = new.client_id
  ) then raise exception 'follow-up site source mismatch';
  elsif new.source_type = 'request' and not exists (
    select 1 from public.client_requests request
    where request.id = new.source_id
      and request.organization_id = new.organization_id
      and request.client_id = new.client_id
    for key share
  ) then raise exception 'follow-up request source mismatch';
  elsif new.source_type = 'job' and not exists (
    select 1 from public.jobs job
    where job.id = new.source_id
      and job.organization_id = new.organization_id
      and job.client_id = new.client_id
  ) then raise exception 'follow-up job source mismatch';
  elsif new.source_type = 'project' and not exists (
    select 1 from public.projects project
    where project.id = new.source_id
      and project.organization_id = new.organization_id
      and project.client_id = new.client_id
  ) then raise exception 'follow-up project source mismatch';
  elsif new.source_type = 'service_case' and not exists (
    select 1 from public.service_cases service_case
    where service_case.id = new.source_id
      and service_case.organization_id = new.organization_id
      and service_case.client_id = new.client_id
  ) then raise exception 'follow-up service case source mismatch';
  elsif new.source_type = 'maintenance_coverage' and not exists (
    select 1 from public.maintenance_coverages coverage
    where coverage.id = new.source_id
      and coverage.organization_id = new.organization_id
      and coverage.client_id = new.client_id
  ) then raise exception 'follow-up maintenance coverage source mismatch';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
