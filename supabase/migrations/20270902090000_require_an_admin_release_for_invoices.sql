-- „Rechnungen brauchen Freigabe“: with the organization's setting on, Büro
-- prepares an invoice and submits it, and only an Admin issues it
-- (werk-flow/werkflow-planning#680, E2c F1). With the setting off, the
-- default, every behavior stays as it was.
--
-- 1. invoice_settings.release_required, off by default.
-- 2. A draft is submitted („Zur Freigabe“) while invoices.submitted_at is
--    set; its status stays 'entwurf', so the issue, its guards and the series
--    read it as the draft it is. submitted_by names who submitted it. An
--    issued invoice keeps both.
-- 3. guard_invoice_release, on every update of a draft, under the series' row
--    lock that every issue and cancel takes first:
--    a. while the setting is on, a draft turns issued only by an Admin, so a
--       Büro member neither issues nor cancels (a Stornorechnung is issued
--       too); an Admin's issue of a submitted draft is its release;
--    b. a draft is submitted only as submit_invoice leaves it: the setting
--       on, its 'submitted' history entry first, only the submission,
--       version and change columns changed;
--    c. a submitted draft returns to a draft only as return_invoice or
--       set_invoice_release_required leaves it: an Admin's 'returned' entry
--       first, only the same columns changed;
--    d. otherwise a submitted draft keeps its fields: only a deleted work's or
--       person's reference clears, and a Schlussrechnung's issue sets its
--       totals beside its deductions (they commit only beside the issue);
--    e. a submitted draft is not deleted while its organization exists.
--    guard_submitted_invoice_lines keeps its lines.
-- 4. submit_invoice, return_invoice and set_invoice_release_required write
--    their history entries and the change in one call; turning the setting
--    off returns every waiting invoice to a draft, each with its entry.
-- 5. get_invoice_release answers the setting, how many invoices wait, and an
--    invoice's submission or last return; list_invoice_page filters
--    'zur_freigabe' and marks each submitted draft.
--
-- Expand-only: two columns, a setting column, a wider history type check, two
-- indexes, new functions and triggers, list_invoice_page replaced with its
-- signature. Rollback: the previous release shows a submitted draft as an
-- Entwurf; its save and Büro's issue are refused by the guard.
--
-- Prevention: Tier 1 (the guards), Tier 2 supabase/tests/invoice_release.sql.

-- 1. The setting.
alter table public.invoice_settings add column release_required boolean not null default false;

-- 2. The submission.
alter table public.invoices
  add column submitted_at timestamptz,
  add column submitted_by uuid references auth.users (id) on delete set null;
create index invoices_submitted_by_idx on public.invoices (submitted_by);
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

-- 3. The guard. Security invoker: it reads only what service_role reads. Refusals:
-- invoice_release_required, invoice_release_off, invoice_submitted.
create function app_private.guard_invoice_release()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
declare
  -- What submit_invoice, return_invoice and set_invoice_release_required write.
  v_submission constant text[] := array['submitted_at', 'submitted_by', 'version', 'updated_by', 'updated_at'];
  -- What a deleted work or person clears.
  v_cleared constant text[] := array['job_id', 'project_id', 'service_case_id', 'created_by', 'updated_by', 'submitted_by'];
  -- What a Schlussrechnung's issue sets beside its deductions before it issues.
  v_final constant text[] := array['line_net_cents', 'tax_cents', 'gross_cents'];
  v_required boolean;
  v_column text;
begin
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
    if new.submitted_at is distinct from now() or new.submitted_by is null
      or new.updated_by is distinct from new.submitted_by or new.version <> old.version + 1
      or to_jsonb(new) - v_submission is distinct from to_jsonb(old) - v_submission
      or not exists (
        select 1 from public.invoice_events event
        where event.organization_id = old.organization_id and event.invoice_id = old.id
          and event.event_type = 'submitted' and event.version = new.version
          and event.actor_id = new.submitted_by and event.created_at = now())
    then
      raise exception 'invoice_submitted';
    end if;
    perform app_private.lock_office_actor(old.organization_id, new.submitted_by);
    return new;
  end if;
  if old.submitted_at is null then
    -- A draft that was never submitted names no submitter.
    if new.submitted_by is not null then raise exception 'invoice_submitted'; end if;
    return new;
  end if;

  -- c. The return, as return_invoice or set_invoice_release_required leaves it: an Admin's entry first.
  if new.submitted_at is null then
    if new.submitted_by is not null or new.version <> old.version + 1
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

  -- d. A submitted draft keeps its fields.
  if new.submitted_at is distinct from old.submitted_at then
    raise exception 'invoice_submitted';
  end if;
  foreach v_column in array v_cleared loop
    if to_jsonb(new) -> v_column is distinct from to_jsonb(old) -> v_column
      and to_jsonb(new) -> v_column <> 'null'::jsonb
    then
      raise exception 'invoice_submitted';
    end if;
  end loop;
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

-- A submitted draft's lines stay as submitted. An update moves no line between invoices: both are checked.
create function app_private.guard_submitted_invoice_lines()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
begin
  if exists (
    select 1 from public.invoices invoice
    where ((tg_op <> 'INSERT' and invoice.id = old.invoice_id and invoice.organization_id = old.organization_id)
      or (tg_op <> 'DELETE' and invoice.id = new.invoice_id and invoice.organization_id = new.organization_id))
      and invoice.status = 'entwurf' and invoice.submitted_at is not null
  ) then
    raise exception 'invoice_submitted';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function app_private.guard_submitted_invoice_lines() from public, anon, authenticated, service_role;
create trigger guard_submitted_invoice_lines before insert or update or delete on public.invoice_lines
  for each row execute function app_private.guard_submitted_invoice_lines();

-- 4. „Zur Freigabe vorlegen“: submits a complete draft from p_expected_version while the setting is on.
-- The server ran the issue's checks first. A retry under the same key answers the first submission.
-- Refusals: invalid_input, not_authorized, those of lock_invoice_draft, invoice_submitted,
-- invoice_incomplete, invoice_release_off.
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
    submitted_by = p_actor_id,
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
    submitted_by = null,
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
-- Refusals: invalid_input, not_authorized.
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
  insert into public.invoice_settings (organization_id) values (p_organization_id)
  on conflict (organization_id) do nothing;
  perform 1 from public.invoice_settings settings where settings.organization_id = p_organization_id for update;
  update public.invoice_settings settings set
    release_required = p_release_required,
    updated_by = p_actor_id,
    updated_at = now()
  where settings.organization_id = p_organization_id and settings.release_required <> p_release_required;
  if p_release_required then return 0; end if;
  for v_invoice in
    select * from public.invoices invoice
    where invoice.organization_id = p_organization_id and invoice.status = 'entwurf'
      and invoice.submitted_at is not null
    order by invoice.id
    for update
  loop
    insert into public.invoice_events (
      organization_id, invoice_id, event_type, status, version, payload, actor_id, attempt_key
    ) values (
      p_organization_id, v_invoice.id, 'returned', 'entwurf', v_invoice.version + 1,
      jsonb_build_object('releaseOff', true), p_actor_id, gen_random_uuid()
    );
    update public.invoices invoice set
      submitted_at = null,
      submitted_by = null,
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
      left join public.profiles profile on profile.id = invoice.submitted_by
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
        order by latest.created_at desc, latest.version desc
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
