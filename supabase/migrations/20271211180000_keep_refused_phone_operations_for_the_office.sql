-- The server keeps every refused or conflicted phone operation until it is
-- settled, for the office (werk-flow/werkflow-planning#720; the owner's
-- decision of 2026-12-03 on werk-flow/werkflow-planning#22).
--
-- 1. field_sync_refusals: one record per (organization, operation id) whose
--    field sync v1 verdict was `rejected` or `conflict`. It holds the person
--    the server identified (never the envelope's actorUserId hint), the kind,
--    the outcome and its code, the captured, sent and received times, and the
--    job or material line the payload named, when the organization holds it,
--    and a fingerprint of the kind, captured time and payload. No free text. Only Admin and Büro of the organization read it; no client
--    writes it.
-- 2. public.record_field_sync_verdicts: the server's only writer. The
--    operations path calls it once per batch with each verdict it answered.
--    A refusal inserts its record once: a resend changes nothing. A later
--    `accepted` or `replayed` send of the same operation by the same person,
--    of the same kind and fingerprint, settles the record as the system's
--    settlement: another kind or content under the id leaves it open.
-- 3. app_private.settle_field_sync_refusal: the office's settlement. Admin
--    and Büro of the organization only. No role executes it yet: the office's
--    screen (werk-flow/werkflow-planning#721) adds the public entry point with
--    its caller, so no uncalled function is exposed until then.
-- 4. app_private.delete_settled_field_sync_refusals: a daily pg_cron run
--    deletes each record 90 days after it was settled. Unsettled records
--    stay.
--
-- Prevention: Tier 2, supabase/tests/field_sync_refusals.sql (the readers,
-- one record per operation id, the settlements and the retention) and
-- supabase/tests/security_boundaries.sql (RLS, grants, definer rules).

create table public.field_sync_refusals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  operation_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind ~ '^[a-z_]{1,40}\.[a-z_]{1,40}$'),
  outcome text not null check (outcome in ('rejected', 'conflict')),
  code text not null check (code ~ '^[a-z_]{1,40}$'),
  -- sha256 of the canonical kind, captured time and payload: binds the settlement to the same operation.
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  captured_at timestamptz not null,
  sent_at timestamptz not null,
  received_at timestamptz not null default now(),
  job_id uuid,
  material_line_id uuid,
  settled_at timestamptz,
  settled_by_kind text check (settled_by_kind in ('system', 'office')),
  -- The office member who settled it; null for the system and after that account's deletion.
  settled_by uuid references auth.users (id) on delete set null,
  constraint field_sync_refusals_operation_key unique (organization_id, operation_id),
  constraint field_sync_refusals_settlement check (
    (settled_at is null) = (settled_by_kind is null)
    and (settled_by is null or settled_by_kind = 'office')
  )
);

create index field_sync_refusals_user_id_idx on public.field_sync_refusals (user_id);
create index field_sync_refusals_settled_by_idx on public.field_sync_refusals (settled_by);
create index field_sync_refusals_settled_at_idx on public.field_sync_refusals (settled_at)
  where settled_at is not null;

alter table public.field_sync_refusals enable row level security;

create policy field_sync_refusals_office_select on public.field_sync_refusals
  for select to authenticated
  using (organization_id in (select app_private.get_user_admin_or_manager_org_ids((select auth.uid()))));

revoke all on table public.field_sync_refusals from public, anon, authenticated, service_role;
grant select on table public.field_sync_refusals to authenticated, service_role;

-- Each verdict of one batch, in the sent order: `{ operationId, kind, outcome,
-- code, fingerprint, capturedAt, sentAt, jobId, lineId }`. The server built the entries
-- from envelopes it parsed and from its own verdicts. A job or line id the
-- organization does not hold is not kept: a refused payload may name another
-- organization's row or one that never existed.
create function public.record_field_sync_verdicts(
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
  v_role public.org_role;
  v_entry record;
begin
  if p_organization_id is null or p_actor_id is null or pg_catalog.jsonb_typeof(p_verdicts) is distinct from 'array'
  then
    raise exception 'invalid_input';
  end if;

  select member.role into v_role from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_actor_id
  for share;
  if v_role is null or not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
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
        (select job.id from public.jobs job
          where job.id = v_entry.job_id and job.organization_id = p_organization_id),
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

-- The office settles one record: Admin and Büro of its organization. A second
-- settlement changes nothing and answers the first one's time.
create function app_private.settle_field_sync_refusal(
  p_organization_id uuid,
  p_actor_id uuid,
  p_refusal_id uuid
)
returns timestamptz
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_role public.org_role;
  v_settled_at timestamptz;
begin
  if p_organization_id is null or p_actor_id is null or p_refusal_id is null then
    raise exception 'invalid_input';
  end if;

  select member.role into v_role from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_actor_id
  for share;
  if v_role is null or v_role not in ('admin', 'buero')
    or not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id)
  then
    raise exception 'not_authorized';
  end if;

  update public.field_sync_refusals refusal
  set settled_at = now(), settled_by_kind = 'office', settled_by = p_actor_id
  where refusal.id = p_refusal_id and refusal.organization_id = p_organization_id
    and refusal.settled_at is null
  returning refusal.settled_at into v_settled_at;
  if v_settled_at is not null then
    return v_settled_at;
  end if;

  select refusal.settled_at into v_settled_at from public.field_sync_refusals refusal
  where refusal.id = p_refusal_id and refusal.organization_id = p_organization_id;
  if not found then
    raise exception 'not_found';
  end if;
  return v_settled_at;
end;
$$;

revoke all on function app_private.settle_field_sync_refusal(uuid, uuid, uuid)
  from public, anon, authenticated, service_role;

-- The owner's retention: a record goes 90 days after it was settled.
create function app_private.delete_settled_field_sync_refusals()
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  c_retention_after_settlement constant interval := interval '90 days';
begin
  delete from public.field_sync_refusals refusal
  where refusal.settled_at < now() - c_retention_after_settlement;
end;
$$;

revoke all on function app_private.delete_settled_field_sync_refusals()
  from public, anon, authenticated, service_role;

select cron.schedule('werkflow-field-sync-refusal-retention', '47 3 * * *',
  'select app_private.delete_settled_field_sync_refusals()');
