-- What a customer sent through a photo link goes once its period has passed (werk-flow/werkflow-planning#1281).
--
-- 1. app_private.photo_case_retention_step is the one rule for the periods. A daily job
--    (app/api/photo-case-retention/route.ts) lists the due cases and applies each in a transaction of its own. It asks
--    no release: a case of an organization whose release ended has the same periods.
-- 2. app_private.erase_photo_case holds what delete_photo_case did under its locks, so the office and the job delete
--    alike and photo_case_deletion_blocker keeps a case from both.
-- 3. queue_storage_purge keeps the original a customer's phone uploaded for one day instead of eight. A phone that
--    repeats its upload a day later can so meet the purge, and complete_storage_purge keeps what was queued again.
-- 4. A Wiedervorlage locks the Anfrage it names. No foreign key does that for it, so a deletion at the same moment
--    could not see it and left it without its Anfrage. That closes the same gap in the office's deletion.
--
-- Expand-only: new functions; delete_photo_case, queue_storage_purge, complete_storage_purge and
-- validate_client_follow_up_org keep their signatures.
--
-- Prevention: Tier 1 (one rule, one transaction and the grants), Tier 2 supabase/tests/photo_case_retention.sql and
-- supabase/tests/photo_case_retention_concurrency.sql.

-- As in 20261118090001_export_the_whole_organization.sql, and the upload of a customer's photo waits one day: no row
-- ever names it, so no restored database misses it, and it is what still carries the photo's metadata.
create or replace function public.queue_storage_purge(p_organization_id uuid, p_paths text[])
returns void
language sql
security invoker
set search_path to ''
as $$
  insert into public.storage_purge_queue as queued (organization_id, storage_path, purge_after)
  select distinct p_organization_id, path,
    case
      when starts_with(path, p_organization_id::text || '/datenexporte/') then now()
      when starts_with(path, p_organization_id::text || '/staging/fotos/') then now() + interval '1 day'
      else now() + interval '8 days'
    end
  from unnest(p_paths) as path
  where path is not null
  on conflict (storage_path) do update
    set purge_after = case
      when starts_with(excluded.storage_path, excluded.organization_id::text || '/datenexporte/')
        then least(queued.purge_after, greatest(excluded.purge_after, queued.writes_end_at))
      else greatest(queued.purge_after, excluded.purge_after)
    end;
$$;

-- As in 20261118090001_export_the_whole_organization.sql, and an entry whose date moved after the purge claimed it
-- stays: whoever queued it again may store the object again, and nothing else would name it.
create or replace function public.complete_storage_purge(p_ids uuid[])
returns void
language sql
security invoker
set search_path to ''
as $$
  delete from public.storage_purge_queue queued
  where queued.id = any(p_ids)
    and queued.purge_after <= now()
    and (queued.writes_end_at is null or queued.writes_end_at <= now());
$$;

-- As in 20260830210609_integrate_p1_20_maintenance_owners.sql, and the Anfrage stays locked until the Wiedervorlage is
-- saved: a deletion waits and then sees it, or it waits for the deletion and is refused.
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
  elsif new.source_type = 'request' then
    perform 1 from public.client_requests request
    where request.id = new.source_id
      and request.organization_id = new.organization_id
      and request.client_id = new.client_id
    for key share;
    if not found then raise exception 'follow-up request source mismatch'; end if;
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

-- Deletes a case with its links, codes and photos, and with p_request_id, its Anfrage. Answers what keeps it, by
-- photo_case_deletion_blocker, and then deletes nothing. Without an actor the history of the photos names nobody: their
-- period had passed. A photo has no earlier version here, because a replaced one keeps the case. The caller holds the
-- case's row.
create function app_private.erase_photo_case(
  p_organization_id uuid, p_case_id uuid, p_request_id uuid, p_actor_id uuid
)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  v_document_ids uuid[];
  v_paths text[];
  v_blocker text;
begin
  -- The Anfrage, then its photos: whoever makes work of them or links them elsewhere waits here or came first.
  perform 1 from public.client_requests request
  where request.organization_id = p_organization_id and request.id = p_request_id
  for update;
  v_document_ids := array(
    select file.document_id from public.photo_case_files file
    where file.organization_id = p_organization_id and file.case_id = p_case_id and file.document_id is not null
    order by file.document_id
  );
  -- An id first, then its row, as in permanently_delete_document. This is the lock of app_private.lock_document_id, which
  -- no role may execute, because definer functions reach it (security_boundaries.sql).
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('document_id:' || document_id::text, 0))
  from unnest(v_document_ids) as document_id;
  -- Also what else belongs to the Anfrage, so a document that is just being restored from the trash keeps it.
  perform 1 from public.documents document
  where document.organization_id = p_organization_id and document.id = any (v_document_ids || array(
    select link.document_id from public.document_links link
    where link.organization_id = p_organization_id and link.request_id = p_request_id
  ))
  order by document.id
  for update;
  v_blocker := public.photo_case_deletion_blocker(p_organization_id, p_case_id);
  if v_blocker is not null then return v_blocker; end if;

  with deleted as (
    delete from public.documents document
    where document.organization_id = p_organization_id and document.id = any (v_document_ids)
    returning document.id, document.folder_id, document.display_name, document.storage_path
  ), noted as (
    insert into public.document_audit_events (organization_id, folder_id, actor_id, event_type, event_payload)
    select p_organization_id, deleted.folder_id, p_actor_id, 'permanently_deleted', jsonb_build_object(
      'documentId', deleted.id, 'displayName', deleted.display_name,
      'storagePaths', jsonb_build_array(deleted.storage_path)
    )
    from deleted
  )
  select array_agg(deleted.storage_path) into v_paths from deleted;
  perform public.queue_storage_purge(p_organization_id, v_paths);
  delete from public.photo_cases photo_case
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id;
  delete from public.client_requests request
  where request.organization_id = p_organization_id and request.id = p_request_id;
  return null;
end;
$$;
revoke all on function app_private.erase_photo_case(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.erase_photo_case(uuid, uuid, uuid, uuid) to service_role;

-- As in 20271222120054_ask_a_customer_for_what_is_missing.sql.
-- Refusals: not_authorized, automation_not_released, photo_case_not_found, photo_case_has_request,
-- photo_case_has_work, photo_case_in_use.
create or replace function public.delete_photo_case(
  p_actor_id uuid,
  p_organization_id uuid,
  p_case_id uuid,
  p_with_request boolean default false,
  p_answers integer default 0
)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_request_id uuid;
  v_blocker text;
begin
  perform app_private.require_photo_case_actor(p_organization_id, p_actor_id);
  select photo_case.request_id into v_request_id from public.photo_cases photo_case
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id
  for update;
  if not found then raise exception 'photo_case_not_found'; end if;
  if v_request_id is not null and p_with_request is not true
    or (select count(*) from public.photo_case_rounds round
      where round.organization_id = p_organization_id and round.case_id = p_case_id
        and round.answered_at is not null) is distinct from p_answers::bigint
  then raise exception 'photo_case_has_request'; end if;
  v_blocker := app_private.erase_photo_case(p_organization_id, p_case_id, v_request_id, p_actor_id);
  if v_blocker is not null then raise exception '%', v_blocker; end if;
end;
$$;

-- What has to go from a case now, null when nothing has:
--   case    never sent: 90 days after its last link or code ended. Sent: 90 days after its Anfrage was last closed, but
--           not while a link still works, because the office may still wait for an answer, and not while
--           photo_case_deletion_blocker keeps it. An Anfrage nobody closes has no period.
--   photos  photos nobody sent: one day after the last link or code that could still send them ended. After the first
--           sending that is one of a further request that is neither answered nor taken back.
create function app_private.photo_case_retention_step(p_case public.photo_cases)
returns text language sql stable security invoker set search_path = '' as $$
  select case
    when links.last_end <= now()
      and case when p_case.received_at is null then links.last_end
        else (select request.closed_at from public.client_requests request
          where request.organization_id = p_case.organization_id and request.id = p_case.request_id)
        end + interval '90 days' <= now()
      and public.photo_case_deletion_blocker(p_case.organization_id, p_case.id) is null
    then 'case'
    when links.last_sending_end + interval '1 day' <= now()
      and exists (select 1 from public.photo_case_files file
        where file.organization_id = p_case.organization_id and file.case_id = p_case.id and file.document_id is null)
    then 'photos'
  end
  from (
    select greatest(p_case.link_issued_at, max(token.expires_at)) as last_end,
      greatest(p_case.link_issued_at, max(token.expires_at) filter (where case
        when token.round_id is null then p_case.received_at is null
        else round.answered_at is null and round.withdrawn_at is null
      end)) as last_sending_end
    from public.photo_case_tokens token
    left join public.photo_case_rounds round
      on round.id = token.round_id and round.case_id = token.case_id and round.organization_id = token.organization_id
    where token.organization_id = p_case.organization_id and token.case_id = p_case.id
  ) links;
$$;
revoke all on function app_private.photo_case_retention_step(public.photo_cases) from public, anon, authenticated;
grant execute on function app_private.photo_case_retention_step(public.photo_cases) to service_role;

-- One page of due cases of every organization after p_after, in id order, so a case whose deletion failed never stops
-- the job from reaching the next one.
create function public.list_photo_cases_due_for_retention(p_limit integer, p_after uuid default null)
returns table (id uuid, organization_id uuid)
language sql stable security invoker set search_path = '' as $$
  select photo_case.id, photo_case.organization_id from public.photo_cases photo_case
  where (p_after is null or photo_case.id > p_after)
    and app_private.photo_case_retention_step(photo_case) is not null
  order by photo_case.id
  limit greatest(p_limit, 0);
$$;
revoke all on function public.list_photo_cases_due_for_retention(integer, uuid) from public, anon, authenticated;
grant execute on function public.list_photo_cases_due_for_retention(integer, uuid) to service_role;

-- Deletes what is due of one case and names it: 'case_deleted', 'photos_deleted' or 'not_due'. It decides once it holds
-- the case and its Anfrage, in the order every other function locks them, so a new link, a further request, a reopened
-- or converted Anfrage that came first keeps the case. A case of another organization reads as not due.
create function public.apply_photo_case_retention(p_organization_id uuid, p_case_id uuid)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.photo_cases;
  v_step text;
begin
  select photo_case.* into v_case from public.photo_cases photo_case
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id
  for update;
  if not found then return 'not_due'; end if;
  perform 1 from public.client_requests request
  where request.organization_id = p_organization_id and request.id = v_case.request_id
  for update;
  v_step := app_private.photo_case_retention_step(v_case);
  -- The deletion never stands in a condition: Postgres evaluates the right side of `null and ...` too.
  if v_step = 'case' then
    if app_private.erase_photo_case(p_organization_id, p_case_id, v_case.request_id, null) is null then
      return 'case_deleted';
    end if;
    -- What keeps the case came while the deletion waited for it; the photos nobody sent have their own period.
    v_step := app_private.photo_case_retention_step(v_case);
  end if;
  if v_step = 'photos' then
    delete from public.photo_case_files file
    where file.organization_id = p_organization_id and file.case_id = p_case_id and file.document_id is null;
    perform app_private.note_photo_case_files(p_organization_id, p_case_id);
    return 'photos_deleted';
  end if;
  return 'not_due';
end;
$$;
revoke all on function public.apply_photo_case_retention(uuid, uuid) from public, anon, authenticated;
grant execute on function public.apply_photo_case_retention(uuid, uuid) to service_role;
