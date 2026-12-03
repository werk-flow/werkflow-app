-- „Rechnungen brauchen Freigabe“: with the organization's setting on, Büro
-- prepares an invoice and submits it, and only an Admin issues it
-- (werk-flow/werkflow-planning#680, E2c F1). With the setting off, the
-- default, every behavior stays as it was.
--
-- 1. invoice_settings.release_required, off by default.
-- 2. A draft is submitted („Zur Freigabe“) while invoices.submitted_at is
--    set; its status stays 'entwurf', so the issue, its guards and the series
--    read it as the draft it is. Its 'submitted' history entry names who
--    submitted it, so no column keeps a person a deleted account would clear
--    on an issued invoice. An issued invoice keeps submitted_at.
-- 3. guard_invoice_release, on every update of a draft, under the series' row
--    lock that every issue and cancel takes first:
--    a. while the setting is on, a draft turns issued only by an Admin, so a
--       Büro member neither issues nor cancels (a Stornorechnung is issued
--       too); an Admin's issue of a submitted draft is its release;
--    b. a draft is submitted only as submit_invoice leaves it: the setting
--       on, its 'submitted' history entry by the updater first, only the
--       submission, version and change columns changed;
--    c. a submitted draft returns to a draft only as return_invoice or
--       set_invoice_release_required leaves it: an Admin's 'returned' entry
--       first, only the same columns changed;
--    d. otherwise a submitted draft keeps its fields: only a deleted work's or
--       person's reference clears, and a Schlussrechnung's issue sets its
--       totals beside its deductions (they commit only beside the issue);
--    e. a submitted draft is not deleted while its organization exists.
--    guard_issued_invoice_lines keeps its lines, and a draft is never
--    inserted submitted.
-- 4. submit_invoice, return_invoice and set_invoice_release_required write
--    their history entries and the change in one call; turning the setting
--    off returns every waiting invoice to a draft, each with its entry. The
--    switch locks the waiting invoices before the series, as an issue does.
-- 5. get_invoice_settings also answers the setting, so the issue and cancel
--    actions refuse Büro before they store an original. get_invoice_release
--    answers the setting, how many invoices wait, and an
--    invoice's submission or last return; list_invoice_page filters
--    'zur_freigabe' and marks each submitted draft.
--
-- Expand-only: a column, a setting column, a wider history type check, an
-- index, new functions and triggers, guard_issued_invoice_lines,
-- list_invoice_page and get_invoice_settings replaced with their signatures
-- (the two readers answer a key more each).
-- Rollback: the previous release shows a submitted draft as an Entwurf; its
-- save and Büro's issue are refused by the guard.
--
-- Prevention: Tier 1 (the guards), Tier 2 supabase/tests/invoice_release.sql.

-- 1. The setting.
alter table public.invoice_settings add column release_required boolean not null default false;

-- 2. The submission.
alter table public.invoices add column submitted_at timestamptz;
create index invoices_waiting_release_idx on public.invoices (organization_id)
  where status = 'entwurf' and submitted_at is not null;

-- @destructive: after release 7a6be1e7d6f0d90c39e5a47f0ff57d0b39b8a31a: the wider check replaces the narrower one; no release writes the new types
alter table public.invoice_events drop constraint invoice_events_type_check;
-- @destructive: after release 7a6be1e7d6f0d90c39e5a47f0ff57d0b39b8a31a: the check binds only invoice_events.event_type, whose values every release meets
alter table public.invoice_events add constraint invoice_events_type_check
  check (event_type in (
    'created', 'saved', 'deleted', 'issued', 'original_registered', 'cancelled', 'submitted', 'returned'
  )) not valid;

-- Whether p_actor_id is an Admin of the organization.
create function app_private.invoice_admin(p_organization_id uuid, p_actor_id uuid)
returns boolean
language sql
stable
security invoker
set search_path to ''
as $$
  select exists (
    select 1 from public.organization_members member
    where member.organization_id = p_organization_id and member.user_id = p_actor_id and member.role = 'admin'
  );
$$;
revoke all on function app_private.invoice_admin(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.invoice_admin(uuid, uuid) to service_role;

-- 3. The guard. Security definer, as guard_issued_invoice: service_role cannot read auth.users, which a
-- cleared person reference is checked against; no role executes it. Refusals: invoice_release_required,
-- invoice_release_off, invoice_submitted.
create function app_private.guard_invoice_release()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  -- What submit_invoice, return_invoice and set_invoice_release_required write.
  v_submission constant text[] := array['submitted_at', 'version', 'updated_by', 'updated_at'];
  -- What a deleted work or person clears.
  v_cleared constant text[] := array['job_id', 'project_id', 'service_case_id', 'created_by', 'updated_by'];
  -- What a Schlussrechnung's issue sets beside its deductions before it issues.
  v_final constant text[] := array['line_net_cents', 'tax_cents', 'gross_cents'];
  v_required boolean;
begin
  -- A draft enters the queue only as submit_invoice leaves it.
  if tg_op = 'INSERT' then
    raise exception 'invoice_submitted';
  end if;
  if tg_op = 'DELETE' then
    if old.submitted_at is null or not exists (
      select 1 from public.organizations organization where organization.id = old.organization_id
    ) then
      return old;
    end if;
    raise exception 'invoice_submitted';
  end if;

  -- a. The issue. The series' row lock first, as issue_invoice and cancel_invoice take it, so the setting
  -- read here is the one a change of it waits behind.
  if new.status <> 'entwurf' then
    select settings.release_required into v_required from public.invoice_settings settings
    where settings.organization_id = old.organization_id
    for update;
    if coalesce(v_required, false) and not app_private.invoice_admin(old.organization_id, new.issued_by) then
      raise exception 'invoice_release_required';
    end if;
    return new;
  end if;

  -- b. The submission, as submit_invoice leaves it.
  if old.submitted_at is null and new.submitted_at is not null then
    select settings.release_required into v_required from public.invoice_settings settings
    where settings.organization_id = old.organization_id
    for update;
    if not coalesce(v_required, false) then
      raise exception 'invoice_release_off';
    end if;
    if new.submitted_at is distinct from now() or new.updated_by is null or new.version <> old.version + 1
      or to_jsonb(new) - v_submission is distinct from to_jsonb(old) - v_submission
      or not exists (
        select 1 from public.invoice_events event
        where event.organization_id = old.organization_id and event.invoice_id = old.id
          and event.event_type = 'submitted' and event.version = new.version
          and event.actor_id = new.updated_by and event.created_at = now())
    then
      raise exception 'invoice_submitted';
    end if;
    perform app_private.lock_office_actor(old.organization_id, new.updated_by);
    return new;
  end if;
  if old.submitted_at is null then
    return new;
  end if;

  -- c. The return, as return_invoice or set_invoice_release_required leaves it: an Admin's entry first.
  if new.submitted_at is null then
    if new.version <> old.version + 1
      or to_jsonb(new) - v_submission is distinct from to_jsonb(old) - v_submission
      or not exists (
        select 1 from public.invoice_events event
        where event.organization_id = old.organization_id and event.invoice_id = old.id
          and event.event_type = 'returned' and event.version = new.version
          and event.actor_id = new.updated_by and event.created_at = now()
          and app_private.invoice_admin(old.organization_id, event.actor_id))
    then
      raise exception 'invoice_submitted';
    end if;
    perform app_private.lock_office_actor(old.organization_id, new.updated_by);
    return new;
  end if;

  -- d. A submitted draft keeps its fields; a reference clears only when its work or person is gone.
  if new.submitted_at is distinct from old.submitted_at
    or (new.job_id is distinct from old.job_id and (new.job_id is not null or exists (
      select 1 from public.jobs job where job.id = old.job_id and job.organization_id = old.organization_id)))
    or (new.project_id is distinct from old.project_id and (new.project_id is not null or exists (
      select 1 from public.projects project
      where project.id = old.project_id and project.organization_id = old.organization_id)))
    or (new.service_case_id is distinct from old.service_case_id and (new.service_case_id is not null or exists (
      select 1 from public.service_cases service_case
      where service_case.id = old.service_case_id and service_case.organization_id = old.organization_id)))
    or (new.created_by is distinct from old.created_by and (new.created_by is not null
      or exists (select 1 from auth.users person where person.id = old.created_by)))
    or (new.updated_by is distinct from old.updated_by and (new.updated_by is not null
      or exists (select 1 from auth.users person where person.id = old.updated_by)))
  then
    raise exception 'invoice_submitted';
  end if;
  if to_jsonb(new) - v_cleared - v_final is distinct from to_jsonb(old) - v_cleared - v_final
    or ((new.line_net_cents, new.tax_cents, new.gross_cents)
        is distinct from (old.line_net_cents, old.tax_cents, old.gross_cents)
      and (old.kind <> 'schlussrechnung' or not exists (
        select 1 from public.invoice_deductions deduction
        where deduction.invoice_id = old.id and deduction.organization_id = old.organization_id)))
  then
    raise exception 'invoice_submitted';
  end if;
  return new;
end;
$$;
revoke all on function app_private.guard_invoice_release() from public, anon, authenticated, service_role;
create trigger guard_invoice_release before update or delete on public.invoices
  for each row when (old.status = 'entwurf')
  execute function app_private.guard_invoice_release();
create trigger guard_invoice_release_insert before insert on public.invoices
  for each row when (new.submitted_at is not null)
  execute function app_private.guard_invoice_release();

-- As in 20270205090000_issue_invoices_with_gapless_numbers.sql, except that a submitted draft's lines stay
-- as submitted too. An update moves no line between invoices: new.invoice_id is checked too.
create or replace function app_private.guard_issued_invoice_lines()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_invoice record;
begin
  for v_invoice in
    select invoice.status, invoice.submitted_at from public.invoices invoice
    where (tg_op <> 'INSERT' and invoice.id = old.invoice_id and invoice.organization_id = old.organization_id)
      or (tg_op <> 'DELETE' and invoice.id = new.invoice_id and invoice.organization_id = new.organization_id)
    for share
  loop
    if v_invoice.status <> 'entwurf' then
      raise exception 'invoice_issued';
    end if;
    if v_invoice.submitted_at is not null then
      raise exception 'invoice_submitted';
    end if;
  end loop;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function app_private.guard_issued_invoice_lines() from public, anon, authenticated, service_role;

-- 4. „Zur Freigabe vorlegen“: submits a complete draft from p_expected_version while the setting is on.
-- The server ran the issue's checks first. A retry under the same key answers the first submission.
-- Refusals: invalid_input, not_authorized, those of lock_invoice_draft, invoice_submitted,
-- invoice_final_issued, invoice_incomplete, invoice_release_off.
create function public.submit_invoice(
  p_actor_id uuid,
  p_organization_id uuid,
  p_invoice_id uuid,
  p_expected_version integer,
  p_attempt_key uuid
)
returns integer
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_earlier public.invoice_events;
  v_invoice public.invoices;
begin
  if p_actor_id is null or p_organization_id is null or p_invoice_id is null or p_expected_version is null
    or p_attempt_key is null
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_earlier := app_private.invoice_attempt(p_organization_id, p_actor_id, p_attempt_key);
  if v_earlier.id is not null then
    if v_earlier.event_type <> 'submitted' or v_earlier.invoice_id <> p_invoice_id then
      raise exception 'invalid_input';
    end if;
    return v_earlier.version;
  end if;
  v_invoice := app_private.lock_invoice_draft(p_organization_id, p_invoice_id, p_expected_version);
  if v_invoice.submitted_at is not null then raise exception 'invoice_submitted'; end if;
  -- One the Admin could never release is not submitted: an instalment or a second Schlussrechnung while one of
  -- its work stands. guard_final_invoice owns the rule and refuses the issue; this answers Büro first. The
  -- series' row lock first, after the draft's as an issue takes them, so a Schlussrechnung in flight is seen.
  perform 1 from public.invoice_settings settings where settings.organization_id = p_organization_id for update;
  if v_invoice.kind <> 'rechnung' and exists (
    select 1 from public.invoices final
    where final.organization_id = p_organization_id and final.id <> v_invoice.id
      and final.kind = 'schlussrechnung' and final.status = 'ausgestellt' and final.cancels_invoice_id is null
      and (final.job_id = v_invoice.job_id or final.project_id = v_invoice.project_id)
  ) then
    raise exception 'invoice_final_issued';
  end if;
  if v_invoice.service_start is null or not exists (
    select 1 from public.invoice_lines line
    where line.invoice_id = v_invoice.id and line.organization_id = p_organization_id
  ) then
    raise exception 'invoice_incomplete';
  end if;
  insert into public.invoice_events (
    organization_id, invoice_id, event_type, status, version, payload, actor_id, attempt_key
  ) values (
    p_organization_id, v_invoice.id, 'submitted', 'entwurf', v_invoice.version + 1, '{}', p_actor_id,
    p_attempt_key
  );
  -- The guard checks the setting under the series' row lock.
  update public.invoices invoice set
    submitted_at = now(),
    version = invoice.version + 1,
    updated_by = p_actor_id,
    updated_at = now()
  where invoice.id = v_invoice.id and invoice.organization_id = p_organization_id
    and invoice.version = p_expected_version;
  return v_invoice.version + 1;
end;
$$;
revoke all on function public.submit_invoice(uuid, uuid, uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.submit_invoice(uuid, uuid, uuid, integer, uuid) to service_role;

-- „Zurückgeben“: an Admin returns a submitted draft to Büro, with an optional note. A retry under the same
-- key answers the first return. Refusals: invalid_input, not_authorized, those of lock_invoice_draft,
-- invoice_not_submitted.
create function public.return_invoice(
  p_actor_id uuid,
  p_organization_id uuid,
  p_invoice_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_note text
)
returns integer
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
  v_earlier public.invoice_events;
  v_invoice public.invoices;
begin
  if p_actor_id is null or p_organization_id is null or p_invoice_id is null or p_expected_version is null
    or p_attempt_key is null or char_length(v_note) > 500
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if not app_private.invoice_admin(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  v_earlier := app_private.invoice_attempt(p_organization_id, p_actor_id, p_attempt_key);
  if v_earlier.id is not null then
    if v_earlier.event_type <> 'returned' or v_earlier.invoice_id <> p_invoice_id then
      raise exception 'invalid_input';
    end if;
    return v_earlier.version;
  end if;
  v_invoice := app_private.lock_invoice_draft(p_organization_id, p_invoice_id, p_expected_version);
  if v_invoice.submitted_at is null then raise exception 'invoice_not_submitted'; end if;
  insert into public.invoice_events (
    organization_id, invoice_id, event_type, status, version, payload, actor_id, attempt_key
  ) values (
    p_organization_id, v_invoice.id, 'returned', 'entwurf', v_invoice.version + 1,
    jsonb_build_object('note', nullif(v_note, '')), p_actor_id, p_attempt_key
  );
  update public.invoices invoice set
    submitted_at = null,
    version = invoice.version + 1,
    updated_by = p_actor_id,
    updated_at = now()
  where invoice.id = v_invoice.id and invoice.organization_id = p_organization_id
    and invoice.version = p_expected_version;
  return v_invoice.version + 1;
end;
$$;
revoke all on function public.return_invoice(uuid, uuid, uuid, integer, uuid, text) from public, anon, authenticated;
grant execute on function public.return_invoice(uuid, uuid, uuid, integer, uuid, text) to service_role;

-- Turns „Rechnungen brauchen Freigabe“ on or off, Admin only, under the series' row lock. Turning it off
-- returns every waiting invoice to a draft, each with its 'returned' entry. Returns how many it returned.
-- Refusals: invalid_input, not_authorized, invoice_release_moved.
create function public.set_invoice_release_required(
  p_actor_id uuid,
  p_organization_id uuid,
  p_release_required boolean
)
returns integer
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_id uuid;
  v_invoice public.invoices;
  v_returned integer := 0;
begin
  if p_actor_id is null or p_organization_id is null or p_release_required is null then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if not app_private.invoice_admin(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  -- The waiting invoices before the series, in the order an issue takes them, so a release in flight,
  -- which holds its invoice and waits for the series, finishes first.
  perform 1 from public.invoices invoice
  where invoice.organization_id = p_organization_id and invoice.status = 'entwurf'
    and invoice.submitted_at is not null
  order by invoice.id
  for update;
  insert into public.invoice_settings (organization_id) values (p_organization_id)
  on conflict (organization_id) do nothing;
  perform 1 from public.invoice_settings settings where settings.organization_id = p_organization_id for update;
  update public.invoice_settings settings set
    release_required = p_release_required,
    updated_by = p_actor_id,
    updated_at = now()
  where settings.organization_id = p_organization_id and settings.release_required <> p_release_required;
  if p_release_required then return 0; end if;
  for v_id in
    select invoice.id from public.invoices invoice
    where invoice.organization_id = p_organization_id and invoice.status = 'entwurf'
      and invoice.submitted_at is not null
    order by invoice.id
  loop
    -- One submitted after the first lock and held by a call that now waits for the series: never wait for
    -- it here. The server calls again, and the first lock then waits for that call. The row is read again
    -- under its lock: a return or release that committed meanwhile leaves nothing to return.
    select * into v_invoice from public.invoices invoice
    where invoice.id = v_id and invoice.organization_id = p_organization_id
    for update skip locked;
    if not found then
      raise exception 'invoice_release_moved';
    end if;
    continue when v_invoice.status <> 'entwurf' or v_invoice.submitted_at is null;
    insert into public.invoice_events (
      organization_id, invoice_id, event_type, status, version, payload, actor_id, attempt_key
    ) values (
      p_organization_id, v_invoice.id, 'returned', 'entwurf', v_invoice.version + 1,
      jsonb_build_object('releaseOff', true), p_actor_id, gen_random_uuid()
    );
    update public.invoices invoice set
      submitted_at = null,
      version = invoice.version + 1,
      updated_by = p_actor_id,
      updated_at = now()
    where invoice.id = v_invoice.id and invoice.organization_id = p_organization_id;
    v_returned := v_returned + 1;
  end loop;
  return v_returned;
end;
$$;
revoke all on function public.set_invoice_release_required(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_invoice_release_required(uuid, uuid, boolean) to service_role;

-- 5. The setting, how many invoices wait for release, and with p_invoice_id that invoice's submission, or its
-- last return while it is a draft again.
create function public.get_invoice_release(p_organization_id uuid, p_invoice_id uuid default null)
returns jsonb
language sql
stable
security invoker
set search_path to ''
as $$
  select jsonb_build_object(
    'required', coalesce((
      select settings.release_required from public.invoice_settings settings
      where settings.organization_id = p_organization_id), false),
    'waitingCount', (
      select count(*) from public.invoices invoice
      where invoice.organization_id = p_organization_id and invoice.status = 'entwurf'
        and invoice.submitted_at is not null),
    'submission', (
      select jsonb_build_object(
        'at', invoice.submitted_at,
        'byName', nullif(btrim(concat_ws(' ', profile.first_name, profile.last_name)), ''))
      from public.invoices invoice
      left join lateral (
        select submitted.actor_id from public.invoice_events submitted
        where submitted.invoice_id = invoice.id and submitted.organization_id = p_organization_id
          and submitted.event_type = 'submitted' and submitted.version = invoice.version
      ) submitter on true
      left join public.profiles profile on profile.id = submitter.actor_id
      where invoice.id = p_invoice_id and invoice.organization_id = p_organization_id
        and invoice.status = 'entwurf' and invoice.submitted_at is not null),
    'returned', (
      select jsonb_build_object(
        'at', event.created_at,
        'byName', nullif(btrim(concat_ws(' ', profile.first_name, profile.last_name)), ''),
        'note', event.payload ->> 'note',
        'releaseOff', coalesce((event.payload ->> 'releaseOff')::boolean, false))
      from public.invoices invoice
      join lateral (
        select latest.* from public.invoice_events latest
        where latest.invoice_id = invoice.id and latest.organization_id = p_organization_id
          and latest.event_type in ('submitted', 'returned')
        order by latest.version desc, latest.created_at desc
        limit 1
      ) event on event.event_type = 'returned'
      left join public.profiles profile on profile.id = event.actor_id
      where invoice.id = p_invoice_id and invoice.organization_id = p_organization_id
        and invoice.status = 'entwurf' and invoice.submitted_at is null)
  );
$$;
revoke all on function public.get_invoice_release(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_invoice_release(uuid, uuid) to service_role;

-- As in 20270901090000_issue_anzahlungs_and_abschlagsrechnungen_for_work.sql, except that p_status
-- 'zur_freigabe' lists the submitted drafts and 'entwurf' the others, each row says whether it is
-- submitted, and the page says how many wait.
create or replace function public.list_invoice_page(
  p_organization_id uuid,
  p_status text default null,
  p_search text default '',
  p_page integer default 1,
  p_page_size integer default 50
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with matching as materialized (
    select invoice.id, invoice.updated_at
    from public.invoices invoice
    join public.clients client on client.id = invoice.client_id and client.organization_id = p_organization_id
    join public.clients recipient
      on recipient.id = invoice.recipient_client_id and recipient.organization_id = p_organization_id
    left join public.invoices referred
      on referred.id = coalesce(invoice.cancels_invoice_id, invoice.corrects_invoice_id)
      and referred.organization_id = p_organization_id
    where invoice.organization_id = p_organization_id
      and (
        p_status is null
        or (p_status = 'zur_freigabe' and invoice.status = 'entwurf' and invoice.submitted_at is not null)
        or (p_status = 'entwurf' and invoice.status = 'entwurf' and invoice.submitted_at is null)
        or (p_status not in ('zur_freigabe', 'entwurf') and invoice.status = p_status)
      )
      and (
        coalesce(p_search, '') = ''
        or strpos(lower(concat_ws(' ', invoice.invoice_number, client.name, recipient.name,
          referred.invoice_number)), lower(p_search)) > 0
      )
  ), page as (
    select * from matching order by updated_at desc, id desc
    limit least(greatest(p_page_size, 1), 100)
    offset (greatest(p_page, 1)::bigint - 1) * least(greatest(p_page_size, 1), 100)
  ) select jsonb_build_object(
    'total', (select count(*) from matching),
    'hasAny', exists (select 1 from public.invoices invoice where invoice.organization_id = p_organization_id),
    'waitingCount', (
      select count(*) from public.invoices invoice
      where invoice.organization_id = p_organization_id and invoice.status = 'entwurf'
        and invoice.submitted_at is not null),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', invoice.id,
        'invoiceNumber', invoice.invoice_number,
        'status', invoice.status,
        'submitted', invoice.status = 'entwurf' and invoice.submitted_at is not null,
        'kind', invoice.kind,
        'clientName', client.name,
        'recipientName', case when invoice.recipient_client_id <> invoice.client_id then recipient.name end,
        'grossCents', invoice.gross_cents,
        'updatedAt', invoice.updated_at,
        'refersTo', case when referred.id is not null then jsonb_build_object(
          'kind', case when invoice.cancels_invoice_id is not null then 'storno' else 'korrektur' end,
          'invoiceNumber', referred.invoice_number) end
      ) order by page.updated_at desc, page.id desc)
      from page
      join public.invoices invoice on invoice.id = page.id and invoice.organization_id = p_organization_id
      join public.clients client on client.id = invoice.client_id and client.organization_id = p_organization_id
      join public.clients recipient
        on recipient.id = invoice.recipient_client_id and recipient.organization_id = p_organization_id
      left join public.invoices referred
        on referred.id = coalesce(invoice.cancels_invoice_id, invoice.corrects_invoice_id)
        and referred.organization_id = p_organization_id
    ), '[]')
  );
$$;
revoke all on function public.list_invoice_page(uuid, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.list_invoice_page(uuid, text, text, integer, integer) to service_role;

-- As in 20270205090000_issue_invoices_with_gapless_numbers.sql, with the release setting, which the issue and
-- cancel actions read with the series' next number.
create or replace function public.get_invoice_settings(p_organization_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path to ''
as $$
declare
  v_settings public.invoice_settings;
  v_version integer := 0;
  v_year integer := extract(year from (now() at time zone 'Europe/Berlin'))::integer;
  v_sequence integer;
begin
  select * into v_settings from public.invoice_settings settings
  where settings.organization_id = p_organization_id;
  if found then
    v_version := v_settings.version;
  else
    v_settings := jsonb_populate_record(null::public.invoice_settings, '{}');
    v_settings.number_prefix := 'RE-';
    v_settings.number_with_year := true;
    v_settings.number_min_digits := 3;
    v_settings.next_number := 1;
    v_settings.payment_due_days := 14;
  end if;
  v_sequence := app_private.next_invoice_sequence(v_settings, v_year);
  return jsonb_build_object(
    'version', v_version,
    'numberPrefix', v_settings.number_prefix,
    'numberWithYear', v_settings.number_with_year,
    'numberMinDigits', v_settings.number_min_digits,
    'nextNumber', v_sequence,
    -- None once issue_invoice refuses the sequence: an exhausted series advertises no number.
    'nextInvoiceNumber', case when v_sequence < 999999999
      then app_private.format_invoice_number(v_settings, v_year, v_sequence) end,
    -- The Berlin year the preview is for; a save of the series read in another year is refused.
    'numberYear', v_year,
    'numbersFixed', v_settings.first_issued_at is not null,
    'paymentDueDays', v_settings.payment_due_days,
    'discountDays', v_settings.discount_days,
    'discountBasisPoints', v_settings.discount_basis_points,
    'releaseRequired', coalesce(v_settings.release_required, false)
  );
end;
$$;
revoke all on function public.get_invoice_settings(uuid) from public, anon, authenticated;
grant execute on function public.get_invoice_settings(uuid) to service_role;
