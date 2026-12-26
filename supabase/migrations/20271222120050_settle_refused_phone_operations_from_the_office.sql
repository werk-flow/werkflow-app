-- The office sees and settles phone work the server refused
-- (werk-flow/werkflow-planning#721; the owner's decision of 2026-12-03 on
-- werk-flow/werkflow-planning#22). The record and its rules are of
-- 20271211180000_keep_refused_phone_operations_for_the_office.sql.
--
-- 1. public.settle_field_sync_refusal: the server's way to the office's
--    settlement. It runs as its owner, because app_private.settle_field_sync_refusal
--    stays no role's to execute. That function rechecks the actor: an effective
--    Admin or Büro member of the organization, else `not_authorized`.
-- 2. field_sync_refusals in Realtime: a new refusal and a settlement reach the
--    office's open Aufgaben. Row level security keeps the events to Admin and
--    Büro of the organization. A deletion notice carries only the two ids.
-- 3. read_office_attention_sets with the organization's open refusals, oldest
--    first, so Aufgaben sends no request of its own for them. The rest is the
--    text of 20271222120030. A row names the person and the job, and answers what
--    its links need: whether the caller decides that person's time corrections,
--    and the state of the one correction the person filed after the refusal
--    for the captured time. Nothing stores that link, so two candidates answer none.
-- 4. public.decides_time_corrections: the server's way to the rule of who
--    decides a person's time, app_private.is_time_approval_holder, which
--    stays closed to service_role (security_boundaries.sql).
-- 5. record_field_sync_verdicts also keeps the job of a named material line,
--    so an entry names its job without a read of the material tables. No
--    released client sends material yet, so no earlier record lacks it.
--
-- Prevention: Tier 2, supabase/tests/field_sync_refusals.sql (who settles, who
-- executes, who receives), supabase/tests/attention_pending_sets.sql (the
-- open refusals), supabase/tests/hot_read_volume.sql (settled ones stay
-- unread), supabase/tests/realtime_deletions.sql and `bun run realtime:check`
-- (the publication and the deletion trigger).

create function public.settle_field_sync_refusal(
  p_organization_id uuid,
  p_actor_id uuid,
  p_refusal_id uuid
)
returns timestamptz
language sql
volatile
security definer
set search_path to ''
as $$
  select app_private.settle_field_sync_refusal(p_organization_id, p_actor_id, p_refusal_id);
$$;

revoke all on function public.settle_field_sync_refusal(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.settle_field_sync_refusal(uuid, uuid, uuid) to service_role;

-- Realtime (docs/technical/realtime-and-caching.md, "Add Realtime data").
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: id is the primary key, so every row that build writes already holds a unique pair
create unique index field_sync_refusals_replident_idx
  on public.field_sync_refusals (id, organization_id);
alter table public.field_sync_refusals
  replica identity using index field_sync_refusals_replident_idx;
create trigger emit_realtime_deletion
  after delete on public.field_sync_refusals
  for each row
  when (not coalesce(old.organization_id::text = any (pg_catalog.string_to_array(
    pg_catalog.current_setting('app.deleting_organization_ids', true), ',')), false))
  execute function app_private.emit_realtime_deletion();
alter publication supabase_realtime add table public.field_sync_refusals;

-- The open refusals only: settled ones stay out for the 90 days they are kept
-- (the pattern of 20271222120010).
create index field_sync_refusals_open_idx on public.field_sync_refusals
  ((case when settled_at is null then organization_id end), received_at, id) where settled_at is null;

-- 20271211180000's function, whose record of a material booking now also keeps
-- the job of the line it names. A use or a return names only its line.
create or replace function public.record_field_sync_verdicts(
  p_organization_id uuid,
  p_actor_id uuid,
  p_verdicts jsonb
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_entry record;
begin
  if p_organization_id is null or p_actor_id is null or pg_catalog.jsonb_typeof(p_verdicts) is distinct from 'array'
  then
    raise exception 'invalid_input';
  end if;

  -- An effective member only: a suspended or ended one records nothing.
  if app_private.effective_member_role(p_organization_id, p_actor_id) is null then
    raise exception 'not_authorized';
  end if;

  for v_entry in
    select
      (element.value ->> 'operationId')::uuid as operation_id,
      element.value ->> 'kind' as kind,
      element.value ->> 'outcome' as outcome,
      element.value ->> 'code' as code,
      element.value ->> 'fingerprint' as fingerprint,
      (element.value ->> 'capturedAt')::timestamptz as captured_at,
      (element.value ->> 'sentAt')::timestamptz as sent_at,
      (element.value ->> 'jobId')::uuid as job_id,
      (element.value ->> 'lineId')::uuid as line_id
    from pg_catalog.jsonb_array_elements(p_verdicts) with ordinality as element(value, position)
    order by element.position
  loop
    if v_entry.outcome in ('accepted', 'replayed') then
      update public.field_sync_refusals refusal
      set settled_at = now(), settled_by_kind = 'system'
      where refusal.organization_id = p_organization_id
        and refusal.operation_id = v_entry.operation_id
        and refusal.user_id = p_actor_id
        and refusal.kind = v_entry.kind
        and refusal.fingerprint = v_entry.fingerprint
        and refusal.settled_at is null;
    elsif v_entry.outcome in ('rejected', 'conflict') then
      insert into public.field_sync_refusals (
        organization_id, operation_id, user_id, kind, outcome, code, fingerprint, captured_at, sent_at, job_id,
        material_line_id
      ) values (
        p_organization_id, v_entry.operation_id, p_actor_id, v_entry.kind, v_entry.outcome, v_entry.code,
        v_entry.fingerprint,
        v_entry.captured_at, v_entry.sent_at,
        coalesce(
          (select job.id from public.jobs job
            where job.id = v_entry.job_id and job.organization_id = p_organization_id),
          (select line.job_id from public.job_material_lines line
            where line.id = v_entry.line_id and line.organization_id = p_organization_id)),
        (select line.id from public.job_material_lines line
          where line.id = v_entry.line_id and line.organization_id = p_organization_id)
      )
      on conflict (organization_id, operation_id) do nothing;
    else
      raise exception 'invalid_input';
    end if;
  end loop;
end;
$$;

revoke all on function public.record_field_sync_verdicts(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.record_field_sync_verdicts(uuid, uuid, jsonb) to service_role;

create function public.decides_time_corrections(
  p_organization_id uuid,
  p_actor_id uuid,
  p_subject_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select app_private.is_time_approval_holder(p_organization_id, p_actor_id, p_subject_user_id);
$$;

revoke all on function public.decides_time_corrections(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.decides_time_corrections(uuid, uuid, uuid) to service_role;

create or replace function public.read_office_attention_sets(p_organization_id uuid, p_user_id uuid, p_limit integer)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
set enable_seqscan = off
set jit = off
set plan_cache_mode = force_generic_plan
as $$
begin
  return public.read_manager_attention_sets(p_organization_id, p_limit) || pg_catalog.jsonb_build_object(
    'ai_approvals', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(pending) order by pending.expires_at, pending.id)
      from (
        select approval.id, approval.thread_id, approval.expires_at,
          item.body -> 'approval' ->> 'title' as title
        from public.ai_approvals approval
        join public.ai_thread_items item
          on item.thread_id = approval.thread_id and item.idempotency_key = approval.item_key
        where approval.organization_id = p_organization_id
          and approval.user_id = p_user_id
          and approval.status = 'pending'
          and approval.expires_at > now()
          and exists (
            select from public.ai_organization_settings setting
            where setting.organization_id = p_organization_id and setting.enabled
          )
        order by approval.expires_at, approval.id
        limit p_limit + 1
      ) pending
    ), '[]'::jsonb),
    'ai_memory_proposals', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(waiting) order by waiting.expires_at, waiting.id)
      from (
        select proposal.id, proposal.document, proposal.change, proposal.expires_at
        from public.ai_memory_proposals proposal
        where proposal.organization_id = p_organization_id and proposal.expires_at > now()
        order by proposal.expires_at, proposal.id
        limit p_limit + 1
      ) waiting
    ), '[]'::jsonb),
    'account_deletion_requests', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(waiting) order by waiting.requested_at, waiting.id)
      from (
        select request.id, request.user_id, request.requested_at, profile.first_name, profile.last_name
        from public.account_deletion_requests request
        join public.profiles profile on profile.id = request.user_id
        where request.organization_id = p_organization_id
          and app_private.p1_24_effective_access_state(p_organization_id, request.user_id) <> 'ended'
        order by request.requested_at, request.id
        limit p_limit + 1
      ) waiting
    ), '[]'::jsonb),
    'field_sync_refusals', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(waiting) order by waiting.received_at, waiting.id)
      from (
        select refusal.id, refusal.kind, refusal.code, refusal.captured_at, refusal.received_at,
          profile.first_name, profile.last_name,
          job.id as job_id, job.job_number, job.title as job_title, project.id as project_id, project.project_number,
          refusal.kind like 'time.%'
            and public.decides_time_corrections(p_organization_id, p_user_id, refusal.user_id) as decides_corrections,
          correction.status as correction_status
        from (
          select open_refusal.*
          from public.field_sync_refusals open_refusal
          where open_refusal.settled_at is null
            and case when open_refusal.settled_at is null then open_refusal.organization_id end = p_organization_id
          order by open_refusal.received_at, open_refusal.id
          limit p_limit + 1
        ) refusal
        left join public.profiles profile on profile.id = refusal.user_id
        left join public.jobs job
          on job.id = refusal.job_id and job.organization_id is not distinct from p_organization_id
        left join public.projects project
          on project.id = job.project_id and project.organization_id is not distinct from p_organization_id
        left join lateral (
          select case when count(*) = 1 then min(candidate.status::text) end as status
          from (
            select request.status
            from public.time_correction_requests request
            join public.time_correction_request_revisions revision
              on revision.request_id = request.id and revision.revision = request.current_revision
            cross join lateral (
              select min((fact.value ->> 'timestamp')::timestamptz) as starts, max((fact.value ->> 'timestamp')::timestamptz) as ends
              from pg_catalog.jsonb_array_elements(revision.proposed_snapshot -> 'facts') fact
            ) proposed
            where refusal.kind = 'time.transition'
              and refusal.code in ('correction_required', 'outside_recording_window')
              and request.organization_id = p_organization_id
              and request.subject_employee_record_id = (
                select record.id from public.employee_records record
                where record.organization_id = p_organization_id and record.user_id = refusal.user_id
              )
              and request.created_at > refusal.received_at
              and request.requested_by = refusal.user_id
              -- A form takes minutes, the phone captures seconds.
              and pg_catalog.date_trunc('minute', refusal.captured_at)
                between pg_catalog.date_trunc('minute', proposed.starts) and proposed.ends
            -- The order serves the index by person and time, so what was filed before the refusal stays
            -- unread. A second match already means that none is named.
            order by request.created_at desc, request.id desc
            limit 2
          ) candidate
        ) correction on true
      ) waiting
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.read_office_attention_sets(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.read_office_attention_sets(uuid, uuid, integer) to service_role;
