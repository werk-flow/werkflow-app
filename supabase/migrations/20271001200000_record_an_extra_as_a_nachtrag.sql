-- A Regie- oder Änderungsnachweis on work with an order becomes a Nachtrag:
-- the project lead confirms or returns it, the office prices, releases,
-- disputes or declines it (werk-flow/werkflow-planning#390, E2a K14).
--
-- WerkFlow records facts and internal decisions and concludes nothing: no
-- step says the customer owes a price.
--
-- 1. work_artifact_change_details gains what the field records on site with
--    the Nachweis: who authorized it for the customer, how (mündlich or
--    schriftlich auf dem Nachweis), on which day, and how it will be charged
--    (nach Aufwand or Preis vereinbart). No amount: a sale price never comes
--    from the field. create_work_artifact_revision writes the four columns;
--    it is the body of 20261201100003 otherwise.
-- 2. order_extras: one Nachtrag per Nachweis, the current state of the lead's
--    review (reported, confirmed, returned, or withdrawn with its Nachweis),
--    the office's decision (open, released, declined) and the price
--    (unpriced, priced, agreed, disputed) with its net amount in cents.
--    order_extra_events: every step with the state it left, never changed.
--    A decided step is corrected by a new step.
-- 3. record_order_extra_from_review: in the same call as the Nachweis's
--    action, a submitted Nachweis on work with an order (the job's, its
--    project's, or the project's) opens its Nachtrag as reported or reports
--    its new revision, which the office decides afresh: a new revision opens
--    the decision and the price again, and the earlier steps stay in the
--    history with the revision they decided. The lead's or an approval
--    holder's review confirms or returns it; withdrawing the Nachweis from
--    review or voiding it withdraws the Nachtrag, which takes no office step
--    and leaves Aufgaben until a new submission. A Nachweis on work without
--    an order stays as before; a Nachtrag once opened follows its Nachweis
--    wherever the work moves, and a review step decides only the revision it
--    reports.
-- 4. decide_order_extra: Admin and Büro price, agree, release, dispute or
--    decline a Nachtrag under its row lock, at the version they saw, with its
--    history entry in the same call. Each step touches the Nachweis, whose
--    Realtime signal reaches the work's pages and, through
--    touch_work_lead, its lead.
-- 5. get_work_extras: the Nachträge of a job or project with their prices,
--    which only the server reads for Admin and Büro. get_artifact_extra_state:
--    where one Nachweis's Nachtrag stands, for the field and the lead: the
--    lead's state, the office's decision and the lead's return reason, and
--    nothing else, no price, no version and no office step.
-- 6. read_manager_attention_sets also returns the unpriced and disputed
--    Nachträge that are not declined (order_extras), for the office's
--    Aufgaben without another request. The other sets stay as in
--    20270415090000.
-- 7. A project lead reads the Regie- und Änderungsnachweise of the work they
--    lead through the Data API once they left the draft, as they already do
--    through the server, so their Aufgaben list and Realtime see a submitted
--    one. A draft, an author's internal one included, stays out.
--
-- Division of work: lib/orders/extras-*.ts establishes identity, the role,
-- the organization and, for the read, the assignment or the lead holding.
-- decide_order_extra checks the manager again under the row lock.
--
-- Expand-only: new types, columns, tables, functions and a policy; two
-- replaced functions keep their signatures and the result of
-- read_manager_attention_sets only gains a key. A previous build's save
-- writes no new column and opens Nachträge through the trigger like this one.
--
-- Prevention: Tier 1 (constraints, the ledger guard, the delete guard, no
-- client grant on either table, the manager check under the lock), Tier 2
-- supabase/tests/order_extras.sql.

-- 1. The field's facts on the Nachweis.
create type public.work_artifact_change_authorization_channel as enum ('verbal', 'written_on_record');
create type public.work_artifact_change_price_basis as enum ('time_and_material', 'agreed_price');

alter table public.work_artifact_change_details
  add column authorized_by text,
  add column authorization_channel public.work_artifact_change_authorization_channel,
  add column authorized_on date,
  add column price_basis public.work_artifact_change_price_basis;

comment on column public.work_artifact_change_details.authorized_by is
  'Who authorized or refused the extra for the customer, as the field recorded it.';
comment on column public.work_artifact_change_details.price_basis is
  'How the extra will be charged, as the field recorded it; never an amount.';

-- 2. The Nachtrag and its history.
create type public.order_extra_lead_state as enum ('reported', 'confirmed', 'returned', 'withdrawn');
create type public.order_extra_decision as enum ('open', 'released', 'declined');
create type public.order_extra_price_status as enum ('unpriced', 'priced', 'agreed', 'disputed');
create type public.order_extra_event_type as enum (
  'reported', 'confirmed', 'returned', 'withdrawn', 'priced', 'agreed', 'released', 'disputed', 'declined'
);

create table public.order_extras (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  work_artifact_id uuid not null,
  job_id uuid,
  project_id uuid,
  -- The Nachweis revision whose submission reported it last.
  evidence_revision_id uuid not null,
  lead_state public.order_extra_lead_state not null default 'reported',
  decision public.order_extra_decision not null default 'open',
  price_status public.order_extra_price_status not null default 'unpriced',
  -- The net amount the office entered; a dispute keeps it.
  amount_cents bigint,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_extras_artifact_fk foreign key (work_artifact_id, organization_id)
    references public.work_artifacts (id, organization_id) on delete cascade,
  constraint order_extras_revision_fk foreign key (evidence_revision_id, organization_id)
    references public.work_artifact_revisions (id, organization_id) on delete cascade,
  constraint order_extras_job_fk foreign key (job_id, organization_id)
    references public.jobs (id, organization_id) on delete cascade,
  constraint order_extras_project_fk foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade,
  constraint order_extras_one_work check (num_nonnulls(job_id, project_id) = 1),
  constraint order_extras_artifact_unique unique (work_artifact_id, organization_id),
  constraint order_extras_id_organization_unique unique (id, organization_id),
  constraint order_extras_price_check check (case price_status
    when 'unpriced' then amount_cents is null
    when 'disputed' then true
    else amount_cents is not null end),
  constraint order_extras_amount_check check (amount_cents between 0 and 100000000),
  constraint order_extras_version_check check (version >= 1)
);

create index order_extras_organization_id_fk_idx on public.order_extras (organization_id);
create index order_extras_revision_idx on public.order_extras (evidence_revision_id, organization_id);
create index order_extras_job_idx on public.order_extras (job_id, organization_id) where job_id is not null;
create index order_extras_project_idx on public.order_extras (project_id, organization_id)
  where project_id is not null;

create table public.order_extra_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  order_extra_id uuid not null,
  event_type public.order_extra_event_type not null,
  -- The Nachweis revision the step was taken on.
  revision_id uuid not null,
  reason text,
  -- The state the step left.
  lead_state public.order_extra_lead_state not null,
  decision public.order_extra_decision not null,
  price_status public.order_extra_price_status not null,
  amount_cents bigint,
  actor_id uuid references auth.users (id) on delete set null,
  -- The office's press, so a retried press answers its first step.
  attempt_key uuid,
  -- The step's own instant, so the steps of one transaction keep their order.
  created_at timestamptz not null default clock_timestamp(),
  constraint order_extra_events_extra_fk foreign key (order_extra_id, organization_id)
    references public.order_extras (id, organization_id) on delete cascade,
  constraint order_extra_events_revision_fk foreign key (revision_id, organization_id)
    references public.work_artifact_revisions (id, organization_id) on delete cascade,
  constraint order_extra_events_attempt_unique unique (organization_id, attempt_key),
  constraint order_extra_events_reason_check
    check (reason is null or length(btrim(reason)) between 3 and 2000),
  constraint order_extra_events_reason_required
    check (event_type not in ('disputed', 'declined') or reason is not null),
  constraint order_extra_events_amount_check
    check (event_type not in ('priced', 'agreed') or amount_cents is not null)
);

create index order_extra_events_extra_idx on public.order_extra_events (order_extra_id, organization_id);
create index order_extra_events_organization_id_fk_idx on public.order_extra_events (organization_id);
create index order_extra_events_revision_idx on public.order_extra_events (revision_id, organization_id);
create index order_extra_events_actor_idx on public.order_extra_events (actor_id);

-- Only the server reads and writes both, through the functions below; no signed-in role reads a row or
-- a column, so no policy grants one.
alter table public.order_extras enable row level security;
revoke all on table public.order_extras from public, anon, authenticated, service_role;
grant select, insert, update on table public.order_extras to service_role;
alter table public.order_extra_events enable row level security;
revoke all on table public.order_extra_events from public, anon, authenticated, service_role;
grant select, insert on table public.order_extra_events to service_role;

-- A step never changes: no update, no delete but a foreign key's cascade.
create trigger guard_event_ledger_history before update or delete on public.order_extra_events
  for each row execute function app_private.guard_event_ledger_history();

-- A Nachtrag keeps its Nachweis and its work, and is deleted only with them.
create function app_private.guard_order_extra()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 then return old; end if;
    raise exception 'order_extra_history_cannot_be_deleted';
  end if;
  if new.organization_id <> old.organization_id or new.work_artifact_id <> old.work_artifact_id
    or new.job_id is distinct from old.job_id or new.project_id is distinct from old.project_id
    or new.created_at <> old.created_at then
    raise exception 'order_extra_identity_immutable';
  end if;
  return new;
end;
$$;
revoke all on function app_private.guard_order_extra() from public, anon, authenticated;
create trigger guard_order_extra before update or delete on public.order_extras
  for each row execute function app_private.guard_order_extra();

-- Whether the job or project holds an order baseline: its own, or for a job its project's.
create function app_private.work_has_order(p_organization_id uuid, p_job_id uuid, p_project_id uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.orders work_order
    where work_order.organization_id = p_organization_id
      and (work_order.job_id = p_job_id
        or work_order.project_id = coalesce(p_project_id, (
          select job.project_id from public.jobs job
          where job.id = p_job_id and job.organization_id = p_organization_id)))
  );
$$;
revoke all on function app_private.work_has_order(uuid, uuid, uuid) from public, anon, authenticated;

-- 3. The Nachweis's submission and review, in the same call as its action.
create function app_private.record_order_extra_from_review()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_artifact public.work_artifacts%rowtype;
  v_extra public.order_extras%rowtype;
  v_event public.order_extra_event_type;
begin
  select * into v_artifact from public.work_artifacts artifact
  where artifact.id = new.artifact_id and artifact.organization_id = new.organization_id;
  if v_artifact.kind is distinct from 'change_work' then return null; end if;
  -- The caller holds the Nachweis's row lock; the Nachtrag is locked after it, as decide_order_extra does.
  select * into v_extra from public.order_extras extra
  where extra.work_artifact_id = new.artifact_id and extra.organization_id = new.organization_id
  for update;

  if new.action_type = 'review_requested' then
    -- The order decides whether a Nachtrag opens; one that exists follows its Nachweis wherever the work moved.
    if v_extra.id is null
      and not app_private.work_has_order(new.organization_id, v_artifact.job_id, v_artifact.project_id) then
      return null;
    end if;
    insert into public.order_extras as extra (
      organization_id, work_artifact_id, job_id, project_id, evidence_revision_id
    ) values (
      new.organization_id, new.artifact_id, v_artifact.job_id, v_artifact.project_id, new.revision_id
    )
    -- A new revision is a new scope: its decision and price open again.
    on conflict (work_artifact_id, organization_id) do update set
      evidence_revision_id = excluded.evidence_revision_id,
      lead_state = 'reported',
      decision = case when extra.evidence_revision_id = excluded.evidence_revision_id
        then extra.decision else 'open' end,
      price_status = case when extra.evidence_revision_id = excluded.evidence_revision_id
        then extra.price_status else 'unpriced' end,
      amount_cents = case when extra.evidence_revision_id = excluded.evidence_revision_id
        then extra.amount_cents end,
      version = extra.version + 1,
      updated_at = now()
    returning * into v_extra;
    v_event := 'reported';
  else
    if v_extra.id is null then return null; end if;
    v_event := case new.action_type when 'internal_approved' then 'confirmed'
      when 'review_withdrawn' then 'withdrawn' when 'voided' then 'withdrawn' else 'returned' end;
    -- A review step decides the revision the Nachtrag reports; withdrawing or voiding ends it whatever it reports.
    update public.order_extras extra set
      lead_state = v_event::text::public.order_extra_lead_state,
      version = extra.version + 1,
      updated_at = now()
    where extra.work_artifact_id = new.artifact_id and extra.organization_id = new.organization_id
      and (v_event = 'withdrawn' or extra.evidence_revision_id = new.revision_id)
    returning * into v_extra;
    if not found then return null; end if;
  end if;

  insert into public.order_extra_events (
    organization_id, order_extra_id, event_type, revision_id, reason, lead_state, decision,
    price_status, amount_cents, actor_id
  ) values (
    new.organization_id, v_extra.id, v_event, new.revision_id, new.reason, v_extra.lead_state,
    v_extra.decision, v_extra.price_status, v_extra.amount_cents, new.created_by
  );
  return null;
end;
$$;
revoke all on function app_private.record_order_extra_from_review() from public, anon, authenticated;
create trigger record_order_extra after insert on public.work_artifact_actions
  for each row
  when (new.action_type in ('review_requested', 'review_withdrawn', 'internal_approved', 'internal_rejected',
    'correction_requested', 'voided'))
  execute function app_private.record_order_extra_from_review();

-- 4. The office's step p_step on the Nachtrag p_extra_id, still at
-- p_expected_version: 'priced' or 'agreed' (mit dem Kunden vereinbart) with
-- the net amount p_amount_cents, 'released', 'disputed' or 'declined' with
-- p_reason. A step that changes nothing is refused. The Nachweis is locked
-- before the Nachtrag, in the order of its own actions, and touched, so the
-- work's pages and its lead hear the step. A repeated p_attempt_key answers
-- its first step.
create function public.decide_order_extra(
  p_organization_id uuid,
  p_actor_id uuid,
  p_extra_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_step text,
  p_reason text,
  p_amount_cents bigint
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_artifact_id uuid;
  v_extra public.order_extras%rowtype;
  v_existing public.order_extra_events%rowtype;
  v_step public.order_extra_event_type;
  v_decision public.order_extra_decision;
  v_price_status public.order_extra_price_status;
  v_amount bigint;
  v_reason text := nullif(btrim(p_reason), '');
begin
  if p_step is null or p_step not in ('priced', 'agreed', 'released', 'disputed', 'declined')
    or (p_step in ('priced', 'agreed') and p_amount_cents is null)
    or (p_step in ('disputed', 'declined') and coalesce(length(v_reason), 0) < 3)
  then raise exception 'invalid_input'; end if;
  v_step := p_step::public.order_extra_event_type;

  -- Hold the membership through the lock waits and the write.
  perform 1 from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_actor_id for share;
  if not app_private.is_work_artifact_manager(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;

  select extra.work_artifact_id into v_artifact_id from public.order_extras extra
  where extra.id = p_extra_id and extra.organization_id = p_organization_id;
  if not found then raise exception 'order_extra_not_found'; end if;
  perform 1 from public.work_artifacts artifact
  where artifact.id = v_artifact_id and artifact.organization_id = p_organization_id for update;
  select * into v_extra from public.order_extras extra
  where extra.id = p_extra_id and extra.organization_id = p_organization_id for update;

  select * into v_existing from public.order_extra_events event
  where event.organization_id = p_organization_id and event.attempt_key = p_attempt_key;
  if found then
    if v_existing.order_extra_id <> p_extra_id or v_existing.event_type <> v_step
      or v_existing.actor_id is distinct from p_actor_id then
      raise exception 'order_extra_attempt_conflict';
    end if;
    return jsonb_build_object('version', v_extra.version, 'replay', true);
  end if;
  if v_extra.version <> p_expected_version then raise exception 'order_extra_changed'; end if;
  if v_extra.lead_state = 'withdrawn' then raise exception 'order_extra_withdrawn'; end if;

  v_decision := case v_step when 'released' then 'released' when 'declined' then 'declined'
    else v_extra.decision end;
  v_price_status := case v_step when 'priced' then 'priced' when 'agreed' then 'agreed'
    when 'disputed' then 'disputed' else v_extra.price_status end;
  v_amount := case when v_step in ('priced', 'agreed') then p_amount_cents else v_extra.amount_cents end;
  if v_decision = v_extra.decision and v_price_status = v_extra.price_status
    and v_amount is not distinct from v_extra.amount_cents then
    raise exception 'order_extra_unchanged';
  end if;

  update public.order_extras extra set
    decision = v_decision,
    price_status = v_price_status,
    amount_cents = v_amount,
    version = extra.version + 1,
    updated_at = now()
  where extra.id = p_extra_id
  returning * into v_extra;
  insert into public.order_extra_events (
    organization_id, order_extra_id, event_type, revision_id, reason, lead_state, decision,
    price_status, amount_cents, actor_id, attempt_key
  ) values (
    p_organization_id, p_extra_id, v_step, v_extra.evidence_revision_id,
    case when v_step in ('disputed', 'declined', 'released') then v_reason end,
    v_extra.lead_state, v_extra.decision, v_extra.price_status, v_extra.amount_cents,
    p_actor_id, p_attempt_key
  );
  update public.work_artifacts artifact set updated_at = now()
  where artifact.id = v_artifact_id and artifact.organization_id = p_organization_id;
  return jsonb_build_object('version', v_extra.version, 'replay', false);
end;
$$;
revoke all on function public.decide_order_extra(uuid, uuid, uuid, integer, uuid, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.decide_order_extra(uuid, uuid, uuid, integer, uuid, text, text, bigint)
  to service_role;

-- 5. The Nachträge of the job or project p_work_id (p_kind 'job' or
-- 'project'), newest first, for Admin and Büro: each with the facts of the
-- Nachweis revision that reported it last, its price and its history, oldest
-- first. At most p_limit + 1 Nachträge and p_limit + 1 steps of each, so the
-- caller sees an overflow instead of a cut.
create function public.get_work_extras(p_organization_id uuid, p_kind text, p_work_id uuid, p_limit integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', extra.id,
      'artifactId', extra.work_artifact_id,
      'version', extra.version,
      'leadState', extra.lead_state,
      'decision', extra.decision,
      'priceStatus', extra.price_status,
      'amountCents', extra.amount_cents,
      'createdAt', extra.created_at,
      'revisionNumber', revision.revision_number,
      'title', revision.title,
      'changeDescription', change.change_description,
      'requestedBy', change.requested_by_context,
      'authorizationState', change.authorization_state,
      'authorizedBy', change.authorized_by,
      'authorizationChannel', change.authorization_channel,
      'authorizedOn', change.authorized_on,
      'priceBasis', change.price_basis,
      'scheduleImpact', change.schedule_impact,
      'events', (
        select coalesce(jsonb_agg(jsonb_build_object(
            'id', step.id,
            'type', step.event_type,
            'reason', step.reason,
            'priceStatus', step.price_status,
            'amountCents', step.amount_cents,
            'createdAt', step.created_at,
            'revisionNumber', step.revision_number,
            'actor', (select jsonb_build_object('firstName', profile.first_name,
                'lastName', profile.last_name, 'email', profile.email)
              from public.profiles profile where profile.id = step.actor_id)
          ) order by step.created_at, step.id), '[]'::jsonb)
        from (
          select event.*, event_revision.revision_number
          from public.order_extra_events event
          join public.work_artifact_revisions event_revision
            on event_revision.id = event.revision_id and event_revision.organization_id = p_organization_id
          where event.organization_id = p_organization_id and event.order_extra_id = extra.id
          order by event.created_at, event.id
          limit p_limit + 1
        ) step
      )
    ) order by extra.created_at desc, extra.id), '[]'::jsonb)
  from (
    select * from public.order_extras candidate
    where candidate.organization_id = p_organization_id
      and ((p_kind = 'job' and candidate.job_id = p_work_id)
        or (p_kind = 'project' and candidate.project_id = p_work_id))
    order by candidate.created_at desc, candidate.id
    limit p_limit + 1
  ) extra
  join public.work_artifact_revisions revision
    on revision.id = extra.evidence_revision_id and revision.organization_id = p_organization_id
  join public.work_artifact_change_details change
    on change.revision_id = revision.id and change.organization_id = p_organization_id;
$$;
revoke all on function public.get_work_extras(uuid, text, uuid, integer) from public, anon, authenticated;
grant execute on function public.get_work_extras(uuid, text, uuid, integer) to service_role;

-- Where the Nachtrag of the Nachweis p_artifact_id stands, for the field and
-- the lead: the lead's state, the office's decision, and the reason of the
-- lead's newest return while it stands returned. Null while it has none.
create function public.get_artifact_extra_state(p_organization_id uuid, p_artifact_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'leadState', extra.lead_state,
    'decision', extra.decision,
    'returnReason', case when extra.lead_state = 'returned' then (
      select event.reason from public.order_extra_events event
      where event.organization_id = p_organization_id and event.order_extra_id = extra.id
        and event.event_type = 'returned'
      order by event.created_at desc, event.id desc
      limit 1
    ) end
  )
  from public.order_extras extra
  where extra.organization_id = p_organization_id and extra.work_artifact_id = p_artifact_id;
$$;
revoke all on function public.get_artifact_extra_state(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_artifact_extra_state(uuid, uuid) to service_role;

-- 6. The office's pending sets with the open Nachträge.
create or replace function public.read_manager_attention_sets(p_organization_id uuid, p_limit integer)
returns jsonb
language sql
stable
security invoker
set search_path to ''
as $$
  select jsonb_build_object(
    'requests', coalesce((
      select jsonb_agg(to_jsonb(open_request) order by open_request.received_at, open_request.id)
      from (
        select
          request.id, request.request_number, request.summary, request.status, request.urgency,
          request.assigned_to, request.received_at, request.callback_due_at,
          coalesce(request.callback_due_at < now(), false) as callback_overdue,
          exists (
            select 1 from public.organization_members member
            where member.organization_id = p_organization_id
              and member.user_id = request.assigned_to
              and member.role in ('admin', 'buero')
              -- A suspended or ended manager keeps the membership row but cannot act.
              and app_private.p1_24_has_effective_access(member.organization_id, member.user_id)
          ) as owner_is_manager
        from public.client_requests request
        where request.organization_id = p_organization_id
          and request.status in ('offen', 'in_klaerung')
        order by request.received_at, request.id
        limit p_limit + 1
      ) open_request
    ), '[]'::jsonb),
    'access_proposals', coalesce((
      select jsonb_agg(to_jsonb(open_proposal) order by open_proposal.proposed_at, open_proposal.id)
      from (
        select
          proposal.id, proposal.job_id, proposal.site_id, proposal.proposed_by, proposal.proposed_at
        from public.site_access_proposals proposal
        where proposal.organization_id = p_organization_id
          and proposal.status = 'open'
        order by proposal.proposed_at, proposal.id
        limit p_limit + 1
      ) open_proposal
    ), '[]'::jsonb),
    'overdue_jobs', coalesce((
      select jsonb_agg(to_jsonb(overdue_job) order by overdue_job.created_at, overdue_job.id)
      from (
        select
          job.id, job.job_number, job.title, job.project_id, job.created_at,
          timed.last_timed_end, all_day.last_all_day_end,
          (
            select case when project.organization_id = p_organization_id then project.project_number end
            from public.projects project
            where project.id = job.project_id
          ) as project_number
        from public.jobs job
        cross join lateral (
          select max(visit.end_at) filter (where visit.organization_id = p_organization_id) as last_timed_end
          from public.planning_occurrences visit
          where visit.job_id = job.id and visit.start_at is not null and visit.status = 'scheduled'
        ) timed
        cross join lateral (
          select max(visit.end_date_exclusive) filter (where visit.organization_id = p_organization_id)
            as last_all_day_end
          from public.planning_occurrences visit
          where visit.job_id = job.id and visit.start_date is not null and visit.status = 'scheduled'
        ) all_day
        where job.organization_id = p_organization_id
          and job.status in ('nicht_bearbeitet', 'in_bearbeitung')
          and job.execution_state is distinct from 'cancelled'
          and (timed.last_timed_end is not null or all_day.last_all_day_end is not null)
          -- No scheduled visit is still running or ahead.
          and coalesce(timed.last_timed_end <= now(), true)
          and coalesce(all_day.last_all_day_end <= (now() at time zone 'Europe/Berlin')::date, true)
        order by job.created_at, job.id
        limit p_limit + 1
      ) overdue_job
    ), '[]'::jsonb),
    'due_maintenance', coalesce((
      select jsonb_agg(to_jsonb(due_item) order by due_item.due_date, due_item.id)
      from (
        select
          due.id, due.due_date, plan.plan_number,
          (
            select site.name
            from public.client_sites site
            where site.id = plan.site_id and site.organization_id = p_organization_id
          ) as site_name,
          coalesce((
            select jsonb_agg(equipment.name order by equipment.name, equipment.id)
            from public.maintenance_plan_revision_equipment link
            join public.installed_equipment equipment
              on equipment.id = link.equipment_id and equipment.organization_id = p_organization_id
            where link.maintenance_plan_revision_id = due.maintenance_plan_revision_id
              and link.organization_id = p_organization_id
              and equipment.archived_at is null
              and equipment.voided_at is null
          ), '[]'::jsonb) as equipment_names
        from public.maintenance_due_work due
        join public.maintenance_plans plan
          on plan.id = due.maintenance_plan_id and plan.organization_id = p_organization_id
        where due.organization_id = p_organization_id
          and due.status = 'open'
          and due.due_date <= (now() at time zone 'Europe/Berlin')::date + 15
        order by due.due_date, due.id
        limit p_limit + 1
      ) due_item
    ), '[]'::jsonb),
    'order_extras', coalesce((
      select jsonb_agg(to_jsonb(open_extra) order by open_extra.created_at, open_extra.id)
      from (
        select
          extra.id, extra.job_id, project.id as project_id, extra.price_status, extra.created_at,
          revision.title, job.job_number, job.title as job_title,
          project.project_number, project.name as project_name
        from public.order_extras extra
        join public.work_artifact_revisions revision
          on revision.id = extra.evidence_revision_id and revision.organization_id = p_organization_id
        left join public.jobs job on job.id = extra.job_id and job.organization_id = p_organization_id
        left join public.projects project
          on project.id = coalesce(extra.project_id, job.project_id) and project.organization_id = p_organization_id
        where extra.organization_id = p_organization_id
          and extra.decision <> 'declined'
          and extra.lead_state <> 'withdrawn'
          and extra.price_status in ('unpriced', 'disputed')
        order by extra.created_at, extra.id
        limit p_limit + 1
      ) open_extra
    ), '[]'::jsonb)
  );
$$;
revoke all on function public.read_manager_attention_sets(uuid, integer) from public, anon, authenticated;
grant execute on function public.read_manager_attention_sets(uuid, integer) to service_role;

-- 7. The lead's Data API read of the Regie- und Änderungsnachweise of their work.
grant execute on function app_private.is_work_lead(uuid, uuid, uuid, uuid) to authenticated;
create policy "Project leads can view the change records of their work"
on public.work_artifacts for select to authenticated
using (
  kind = 'change_work'
  and status <> 'draft'
  and app_private.is_work_lead(organization_id, job_id, project_id, (select auth.uid()))
);

-- 1. The revision writer with the field's facts on a Regie- oder Änderungsnachweis.
create or replace function public.create_work_artifact_revision(
  p_organization_id uuid,
  p_actor_id uuid,
  p_artifact_id uuid,
  p_revision_id uuid,
  p_expected_version bigint,
  p_job_id uuid,
  p_project_id uuid,
  p_kind public.work_artifact_kind,
  p_visibility public.work_artifact_visibility,
  p_captured_at timestamptz,
  p_title text,
  p_content jsonb,
  p_corrects_revision_id uuid,
  p_correction_reason text,
  p_submit boolean,
  p_submit_action_id uuid,
  p_draft_changed_at timestamptz
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_artifact public.work_artifacts%rowtype;
  v_existing_revision public.work_artifact_revisions%rowtype;
  v_revision_number integer;
  v_resulting_version bigint;
  v_line jsonb;
  v_line_number integer := 0;
begin
  select * into v_existing_revision from public.work_artifact_revisions revision
  where revision.id = p_revision_id;
  if found then
    if v_existing_revision.artifact_id <> p_artifact_id
      or v_existing_revision.organization_id <> p_organization_id then
      raise exception 'work_artifact_revision_idempotency_conflict';
    end if;
    select * into v_artifact from public.work_artifacts artifact where artifact.id = p_artifact_id;
    if not app_private.can_access_work_artifact_target(
      p_organization_id, v_artifact.job_id, v_artifact.project_id, p_actor_id
    ) then raise exception 'work_artifact_not_authorized'; end if;
    return jsonb_build_object(
      'artifactId', p_artifact_id, 'revisionId', p_revision_id,
      'revisionNumber', v_existing_revision.revision_number,
      'version', v_artifact.version, 'status', v_artifact.status, 'duplicate', true
    );
  end if;

  if not app_private.can_access_work_artifact_target(
    p_organization_id, p_job_id, p_project_id, p_actor_id
  ) then raise exception 'work_artifact_not_authorized'; end if;

  select * into v_artifact from public.work_artifacts artifact
  where artifact.id = p_artifact_id for update;

  if not found then
    if p_expected_version is not null and p_expected_version <> 0 then
      raise exception 'work_artifact_stale_version';
    end if;
    insert into public.work_artifacts (
      id, organization_id, job_id, project_id, kind, status, version, created_by
    ) values (
      p_artifact_id, p_organization_id, p_job_id, p_project_id, p_kind,
      case when p_submit then 'submitted'::public.work_artifact_status
        else 'draft'::public.work_artifact_status end, 1, p_actor_id
    ) returning * into v_artifact;
    v_revision_number := 1;
    v_resulting_version := 1;
  else
    if v_artifact.organization_id <> p_organization_id
      or v_artifact.job_id is distinct from p_job_id
      or v_artifact.project_id is distinct from p_project_id
      or v_artifact.kind <> p_kind then
      raise exception 'work_artifact_identity_mismatch';
    end if;
    if v_artifact.status = 'voided' then raise exception 'work_artifact_is_voided'; end if;
    if v_artifact.version is distinct from p_expected_version then
      raise exception 'work_artifact_stale_version';
    end if;
    -- A coworker's internal draft stays with its author: only the author or
    -- a manager writes its next revision.
    if exists (
      select 1 from public.work_artifact_revisions current_revision
      where current_revision.id = v_artifact.current_revision_id
        and current_revision.visibility = 'internal_only'
        and current_revision.created_by <> p_actor_id
    ) and not app_private.is_work_artifact_manager(p_organization_id, p_actor_id)
    then raise exception 'work_artifact_not_authorized'; end if;
    if v_artifact.current_revision_id is not null
      and (v_artifact.status <> 'draft' or exists (
        select 1 from public.work_artifact_actions action
        where action.revision_id = v_artifact.current_revision_id
      ))
      and (p_corrects_revision_id is distinct from v_artifact.current_revision_id
        or length(btrim(p_correction_reason)) < 3)
    then raise exception 'work_artifact_correction_reason_required'; end if;

    select coalesce(max(revision.revision_number), 0) + 1 into v_revision_number
    from public.work_artifact_revisions revision
    where revision.artifact_id = p_artifact_id;
    v_resulting_version := v_artifact.version + 1;
  end if;

  insert into public.work_artifact_revisions (
    id, organization_id, artifact_id, revision_number, kind, visibility,
    captured_at, site_id, instruction_item_id, title, summary, customer_statement,
    corrects_revision_id, correction_reason, requires_customer_response,
    requires_signature, work_date, progress, people_present, weather_conditions,
    site_conditions, deliveries, impediments, decisions, notable_events,
    visit_started_at, visit_ended_at, performed_work, outstanding_work,
    materials_summary, next_visit_at, measurement_date, measurement_location,
    measurement_notes, created_by, draft_changed_at
  ) values (
    p_revision_id, p_organization_id, p_artifact_id, v_revision_number, p_kind,
    p_visibility, p_captured_at,
    nullif(p_content->>'siteId', '')::uuid,
    nullif(p_content->>'instructionItemId', '')::uuid,
    btrim(p_title), nullif(btrim(p_content->>'summary'), ''),
    nullif(btrim(p_content->>'customerStatement'), ''), p_corrects_revision_id,
    nullif(btrim(p_correction_reason), ''),
    coalesce((p_content->>'requiresCustomerResponse')::boolean, false),
    coalesce((p_content->>'requiresSignature')::boolean, false),
    nullif(p_content->>'workDate', '')::date,
    nullif(btrim(p_content->>'progress'), ''),
    nullif(btrim(p_content->>'peoplePresent'), ''),
    nullif(btrim(p_content->>'weatherConditions'), ''),
    nullif(btrim(p_content->>'siteConditions'), ''),
    nullif(btrim(p_content->>'deliveries'), ''),
    nullif(btrim(p_content->>'impediments'), ''),
    nullif(btrim(p_content->>'decisions'), ''),
    nullif(btrim(p_content->>'notableEvents'), ''),
    nullif(p_content->>'visitStartedAt', '')::timestamptz,
    nullif(p_content->>'visitEndedAt', '')::timestamptz,
    nullif(btrim(p_content->>'performedWork'), ''),
    nullif(btrim(p_content->>'outstandingWork'), ''),
    nullif(btrim(p_content->>'materialsSummary'), ''),
    nullif(p_content->>'nextVisitAt', '')::timestamptz,
    nullif(p_content->>'measurementDate', '')::date,
    nullif(btrim(p_content->>'measurementLocation'), ''),
    nullif(btrim(p_content->>'measurementNotes'), ''), p_actor_id, p_draft_changed_at
  );

  if p_kind = 'measurement' then
    for v_line in select value from jsonb_array_elements(coalesce(p_content->'measurementLines', '[]'::jsonb))
    loop
      v_line_number := v_line_number + 1;
      insert into public.work_artifact_measurement_lines (
        id, organization_id, revision_id, line_number, description, location,
        quantity, unit, note
      ) values (
        coalesce(nullif(v_line->>'id', '')::uuid, gen_random_uuid()),
        p_organization_id, p_revision_id, v_line_number,
        btrim(v_line->>'description'), nullif(btrim(v_line->>'location'), ''),
        (v_line->>'quantity')::numeric(14,3),
        (v_line->>'unit')::public.work_artifact_measurement_unit,
        nullif(btrim(v_line->>'note'), '')
      );
    end loop;
  elsif p_kind = 'defect' then
    insert into public.work_artifact_defect_details (
      revision_id, organization_id, description, severity, location,
      responsible_employee_record_id, responsibility_context, due_date, state,
      proposed_resolution, resolution_summary
    ) values (
      p_revision_id, p_organization_id, btrim(p_content->>'defectDescription'),
      (p_content->>'defectSeverity')::public.work_artifact_defect_severity,
      btrim(p_content->>'defectLocation'),
      nullif(p_content->>'responsibleEmployeeRecordId', '')::uuid,
      nullif(btrim(p_content->>'responsibilityContext'), ''),
      nullif(p_content->>'dueDate', '')::date,
      coalesce(nullif(p_content->>'defectState', '')::public.work_artifact_defect_state, 'open'),
      nullif(btrim(p_content->>'proposedResolution'), ''),
      nullif(btrim(p_content->>'resolutionSummary'), '')
    );
  elsif p_kind = 'change_work' then
    insert into public.work_artifact_change_details (
      revision_id, organization_id, change_description, change_reason,
      requested_by_context, expected_labor_minutes, actual_labor_minutes,
      expected_material_summary, actual_material_summary, authorization_state,
      schedule_impact, authorized_by, authorization_channel, authorized_on, price_basis
    ) values (
      p_revision_id, p_organization_id, btrim(p_content->>'changeDescription'),
      btrim(p_content->>'changeReason'), btrim(p_content->>'requestedByContext'),
      nullif(p_content->>'expectedLaborMinutes', '')::integer,
      nullif(p_content->>'actualLaborMinutes', '')::integer,
      nullif(btrim(p_content->>'expectedMaterialSummary'), ''),
      nullif(btrim(p_content->>'actualMaterialSummary'), ''),
      coalesce(nullif(p_content->>'authorizationState', '')::public.work_artifact_change_authorization_state, 'not_requested'),
      nullif(btrim(p_content->>'scheduleImpact'), ''),
      nullif(btrim(p_content->>'authorizedBy'), ''),
      nullif(p_content->>'authorizationChannel', '')::public.work_artifact_change_authorization_channel,
      nullif(p_content->>'authorizedOn', '')::date,
      nullif(p_content->>'priceBasis', '')::public.work_artifact_change_price_basis
    );
  end if;

  if p_submit then perform app_private.validate_submitted_work_artifact_revision(p_revision_id); end if;

  update public.work_artifacts set
    current_revision_id = p_revision_id,
    status = case when p_submit then 'submitted'::public.work_artifact_status
      else 'draft'::public.work_artifact_status end,
    version = v_resulting_version,
    updated_at = now()
  where id = p_artifact_id;

  if p_submit then
    if p_submit_action_id is null then raise exception 'work_artifact_submit_action_id_required'; end if;
    insert into public.work_artifact_actions (
      id, organization_id, artifact_id, revision_id, action_type, created_by
    ) values (
      p_submit_action_id, p_organization_id, p_artifact_id, p_revision_id,
      'review_requested', p_actor_id
    );
  end if;

  return jsonb_build_object(
    'artifactId', p_artifact_id, 'revisionId', p_revision_id,
    'revisionNumber', v_revision_number, 'version', v_resulting_version,
    'status', case when p_submit then 'submitted'::public.work_artifact_status
      else 'draft'::public.work_artifact_status end,
    'duplicate', false
  );
end;
$$;

revoke all on function public.create_work_artifact_revision(
  uuid, uuid, uuid, uuid, bigint, uuid, uuid, public.work_artifact_kind,
  public.work_artifact_visibility, timestamptz, text, jsonb, uuid, text, boolean, uuid, timestamptz
) from public, anon, authenticated;
grant execute on function public.create_work_artifact_revision(
  uuid, uuid, uuid, uuid, bigint, uuid, uuid, public.work_artifact_kind,
  public.work_artifact_visibility, timestamptz, text, jsonb, uuid, text, boolean, uuid, timestamptz
) to service_role;
