-- A member asks the Admin of an organization to delete their account
-- (werk-flow/werkflow-planning#725, docs/features/employee-management.md). The
-- row says who asked, where and when, nothing else. It has no status: the
-- person withdraws it by deleting it, and it is deleted when their access or
-- the membership ends, so a reactivation brings no old request back.
--
-- The server writes and reads through the service role
-- (lib/account-deletion). Client roles read no person: the Admin's client gets
-- the bare ids that tell Aufgaben to read again.
create table public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  user_id uuid not null,
  requested_at timestamptz not null default now(),
  -- One request per person and organization: asking again adds none.
  constraint account_deletion_requests_one_per_member unique (organization_id, user_id),
  -- Only a member can ask, and the request ends with the membership, so also
  -- with the organization and with the login.
  constraint account_deletion_requests_member_fkey foreign key (user_id, organization_id)
    references public.organization_members (user_id, organization_id) on delete cascade
);

alter table public.account_deletion_requests enable row level security;

create policy account_deletion_requests_select_admin on public.account_deletion_requests
  for select to authenticated
  using (organization_id in (select app_private.get_user_admin_org_ids((select auth.uid()))));

revoke all on table public.account_deletion_requests from public, anon, authenticated, service_role;
grant select (id, organization_id) on table public.account_deletion_requests to authenticated;
grant select, insert, delete on table public.account_deletion_requests to service_role;

-- Realtime (docs/technical/realtime-and-caching.md, "Adding new Realtime data").
create unique index account_deletion_requests_replident_idx
  on public.account_deletion_requests (id, organization_id);
alter table public.account_deletion_requests
  replica identity using index account_deletion_requests_replident_idx;
create trigger emit_realtime_deletion
  after delete on public.account_deletion_requests
  for each row
  when (not coalesce(old.organization_id::text = any (pg_catalog.string_to_array(
    pg_catalog.current_setting('app.deleting_organization_ids', true), ',')), false))
  execute function app_private.emit_realtime_deletion();
alter publication supabase_realtime add table public.account_deletion_requests;

-- Ended access settles the request: the Admin did what was asked. The delete also tells the views that show the
-- request (emit_realtime_deletion), which do not listen to access changes. A write that finds the access already
-- ended deletes it too: an end planned for a day that has come is not written on that day, so the next write
-- may be the reactivation.
create function app_private.settle_account_deletion_request()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_ended boolean := new.state = 'ended';
  v_user_id uuid;
begin
  if tg_op = 'UPDATE' then
    v_ended := v_ended
      or case when old.scheduled_for <= clock_timestamp() then old.scheduled_state else old.state end = 'ended';
  end if;
  if not v_ended then return null; end if;
  -- Locks the personnel record before the request, as remove_member_with_time_capture does. Else the transition
  -- would hold the request while its event waits for the record, and the removal the other way round.
  select employee.user_id into v_user_id from public.employee_records employee
  where employee.id = new.employee_record_id and employee.organization_id = new.organization_id
  for key share;
  delete from public.account_deletion_requests request
  where request.organization_id = new.organization_id and request.user_id = v_user_id;
  return null;
end $$;
revoke all on function app_private.settle_account_deletion_request() from public, anon, authenticated, service_role;
create trigger settle_account_deletion_request after insert or update on public.personnel_access_lifecycles
  for each row execute function app_private.settle_account_deletion_request();

-- The office's pending sets gain the waiting requests, so Aufgaben and its
-- count add no request. An end planned for a day that has come has deleted
-- nothing yet, so the read leaves that person out. Only Admin's tasks use the set
-- (lib/attention/account-deletion-tasks.ts).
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
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.read_office_attention_sets(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.read_office_attention_sets(uuid, uuid, integer) to service_role;
