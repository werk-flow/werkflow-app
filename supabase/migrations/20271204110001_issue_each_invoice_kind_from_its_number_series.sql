-- Several gapless number series per organization, each invoice kind issued
-- from the series the Admin chose for it (werk-flow/werkflow-planning#686,
-- E2c N1).
--
-- 1. invoice_number_series: a name, the format R4 kept in invoice_settings
--    (prefix, year in the number with a yearly restart, least digits), the
--    next number and whether the series is active. R4's series becomes each
--    organization's first row, „Standard“, with the same format, next number,
--    year and fixed state, and every issued invoice names it. A new
--    organization starts with „Standard“ too. invoice_settings' number columns
--    are read and written no more; a later release drops them.
-- 2. invoice_kind_series: the series each kind issues from; „Standard“
--    serves every kind to start. A kind names only an active series of its
--    organization, and an active series a kind names stays active.
-- 3. No two series of an organization format the same number: a prefix that
--    equals another series' prefix, or extends it by digits and hyphens only,
--    is refused, compared without case. Every number is its prefix followed
--    by digits and hyphens, so two prefixes that pass can never print the
--    same number. The unique number per organization stays the backstop.
-- 4. invoices.series_id: the issue takes its kind's series, a Stornorechnung
--    the series of the invoice it cancels (take_invoice_series, under the
--    series' row lock), and advance_invoice_series steps that series past the
--    number it took. guard_invoice_number_series is R4's series guard per
--    series: from the first issue on the format stays, and the number moves
--    only one step past a number an issued invoice of that series holds.
-- 5. issue_invoice and cancel_invoice take the organization's lock first
--    (its invoice_settings row, which F1's release guard and W1b's
--    Schlussrechnung guard read under), then the series' row, and number from
--    that series. get_invoice_next_number answers the number an invoice's
--    issue or Storno would take now, which the server checks it under.
-- 6. The Admin keeps the series (save_ and delete_invoice_number_series) and
--    the kinds (set_invoice_kind_series). get_invoice_settings includes both
--    through get_invoice_number_series in the same read as the terms and
--    release setting. Its legacy number fields and save_invoice_settings use
--    the series a plain Rechnung takes, so a rollback's settings page and
--    issue of a Rechnung keep working.
--
-- Expand-only: two new tables, a nullable column with its key (not valid, so
-- no scan of invoices; a later release validates it), new functions and
-- triggers, issue_invoice, cancel_invoice,
-- advance_invoice_series, get_invoice_settings and save_invoice_settings
-- replaced with their signatures.
-- Rollback: the previous release checks every issue under the number of the
-- series a Rechnung takes; an invoice of a kind with another series is
-- refused invoice_number_moved, so no number is skipped or shared.
--
-- Prevention: Tier 1 (the guards, the overlap rule, no client grant), Tier 2
-- supabase/tests/invoice_number_series.sql and invoice_issue_concurrency.sql.

-- No issue, cancel or settings write runs while R4's counters are copied and every issued invoice
-- is named: an issue that committed in between would leave „Standard“ behind its last number. The
-- runner applies the file as one implicit transaction, which refuses a top-level LOCK; taken in a
-- block, the lock holds until the migration commits. invoices first, in the mode its ALTER below needs,
-- since an issue in flight holds its draft's row before it reaches invoice_settings.
-- organizations before both, in the mode its CREATE TRIGGER below needs: no organization is created
-- between the copy, whose snapshot would miss it, and the trigger that starts a new one's series. An
-- organization committed before the lock is copied; one that waits for it runs the trigger. Creating
-- or deleting an organization takes its own row before invoices, and an issue reads organizations only
-- under row locks, which this mode lets through, so the order meets theirs.
do $$
begin
  lock table public.organizations in share row exclusive mode;
  lock table public.invoices in access exclusive mode;
  lock table public.invoice_settings in share row exclusive mode;
end;
$$;

-- 1. The series.
create table public.invoice_number_series (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  number_prefix text not null default 'RE-',
  -- With the year the number reads <prefix><year>-<n> and n restarts at 1 each year.
  number_with_year boolean not null default true,
  number_min_digits integer not null default 3,
  next_number integer not null default 1,
  -- The year next_number counts in; null until the first save or issue.
  number_year integer,
  -- The first issue fixes prefix, year and digits; only issuing moves the number then.
  first_issued_at timestamptz,
  active boolean not null default true,
  version integer not null default 1,
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint invoice_number_series_key unique (id, organization_id),
  constraint invoice_number_series_name_check check (name = btrim(name) and char_length(name) between 1 and 60),
  constraint invoice_number_series_prefix_check check (number_prefix ~ '^[A-Za-z0-9._/-]{0,20}$'),
  constraint invoice_number_series_digits_check check (number_min_digits between 1 and 10),
  constraint invoice_number_series_next_number_check check (next_number between 1 and 999999999),
  constraint invoice_number_series_year_check check (number_year between 2000 and 2999),
  constraint invoice_number_series_version_check check (version >= 1)
);
create unique index invoice_number_series_name_idx on public.invoice_number_series (organization_id, lower(name));
create index invoice_number_series_created_by_idx on public.invoice_number_series (created_by);
create index invoice_number_series_updated_by_idx on public.invoice_number_series (updated_by);

alter table public.invoice_number_series enable row level security;
revoke all on table public.invoice_number_series from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.invoice_number_series to service_role;

-- 2. The series of each kind.
create table public.invoice_kind_series (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null,
  series_id uuid not null,
  primary key (organization_id, kind),
  constraint invoice_kind_series_kind_check
    check (kind in ('rechnung', 'anzahlungsrechnung', 'abschlagsrechnung', 'schlussrechnung')),
  constraint invoice_kind_series_series_fk foreign key (series_id, organization_id)
    references public.invoice_number_series (id, organization_id)
);
create index invoice_kind_series_series_idx on public.invoice_kind_series (series_id, organization_id);

alter table public.invoice_kind_series enable row level security;
revoke all on table public.invoice_kind_series from public, anon, authenticated, service_role;
grant select, insert, update on table public.invoice_kind_series to service_role;

-- An organization's first series, „Standard“, serving every kind: R4's series in invoice_settings with
-- its format, next number, year and fixed state, or R4's defaults without one. The migration starts it
-- for every organization, before the series guard, and a new organization's insert starts it too.
create function app_private.start_invoice_number_series(p_organization_id uuid)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_series uuid;
begin
  insert into public.invoice_number_series (
    organization_id, name, number_prefix, number_with_year, number_min_digits, next_number, number_year,
    first_issued_at, updated_by
  )
  select p_organization_id, 'Standard', coalesce(settings.number_prefix, 'RE-'),
    coalesce(settings.number_with_year, true), coalesce(settings.number_min_digits, 3),
    coalesce(settings.next_number, 1), settings.number_year, settings.first_issued_at, settings.updated_by
  from (select p_organization_id as organization_id) organization
  left join public.invoice_settings settings on settings.organization_id = organization.organization_id
  returning id into v_series;
  insert into public.invoice_kind_series (organization_id, kind, series_id)
  select p_organization_id, kind.kind, v_series
  from unnest(array['rechnung', 'anzahlungsrechnung', 'abschlagsrechnung', 'schlussrechnung']) as kind(kind);
end;
$$;
revoke all on function app_private.start_invoice_number_series(uuid) from public, anon, authenticated, service_role;
select app_private.start_invoice_number_series(organization.id) from public.organizations organization;

-- 3. The series an issued invoice took.
alter table public.invoices add column series_id uuid;
-- @destructive: after release 7a6be1e7d6f0d90c39e5a47f0ff57d0b39b8a31a: that release writes series_id nowhere; every issue it makes runs through issue_invoice, whose trigger here names the series
alter table public.invoices add constraint invoices_series_fk foreign key (series_id, organization_id)
  references public.invoice_number_series (id, organization_id) not valid;
create index invoices_series_idx on public.invoices (series_id, organization_id) where series_id is not null;
-- Every issued invoice took R4's one series. The guard of issued invoices refuses any change, this one too.
alter table public.invoices disable trigger guard_issued_invoice;
update public.invoices invoice set series_id = series.id
from public.invoice_number_series series
where series.organization_id = invoice.organization_id and invoice.status <> 'entwurf';
alter table public.invoices enable trigger guard_issued_invoice;

-- The sequence and number of a series, as R4's next_invoice_sequence and format_invoice_number for
-- invoice_settings. New names, so the previous release's calls keep R4's signatures.
create function app_private.next_series_invoice_sequence(p_series public.invoice_number_series, p_year integer)
returns integer
language sql
immutable
set search_path to ''
as $$
  select case
    when p_series.number_with_year and p_series.number_year < p_year then 1
    else p_series.next_number
  end;
$$;
create function app_private.format_series_invoice_number(
  p_series public.invoice_number_series,
  p_year integer,
  p_sequence integer
)
returns text
language sql
immutable
set search_path to ''
as $$
  select p_series.number_prefix
    || case when p_series.number_with_year then p_year::text || '-' else '' end
    || lpad(p_sequence::text, greatest(p_series.number_min_digits, length(p_sequence::text)), '0');
$$;
revoke all on function app_private.next_series_invoice_sequence(public.invoice_number_series, integer)
  from public, anon, authenticated;
revoke all on function app_private.format_series_invoice_number(public.invoice_number_series, integer, integer)
  from public, anon, authenticated;
grant execute on function app_private.next_series_invoice_sequence(public.invoice_number_series, integer) to service_role;
grant execute on function app_private.format_series_invoice_number(public.invoice_number_series, integer, integer)
  to service_role;

-- Whether two prefixes could print the same number: one equals the other or extends it by digits and
-- hyphens, the only characters after a prefix. Without case, so no two numbers differ by case alone.
create function app_private.invoice_prefixes_overlap(p_one text, p_other text)
returns boolean
language sql
immutable
set search_path to ''
as $$
  select (starts_with(lower(p_other), lower(p_one)) and substr(p_other, length(p_one) + 1) ~ '^[0-9-]*$')
    or (starts_with(lower(p_one), lower(p_other)) and substr(p_one, length(p_other) + 1) ~ '^[0-9-]*$');
$$;
revoke all on function app_private.invoice_prefixes_overlap(text, text) from public, anon, authenticated;
grant execute on function app_private.invoice_prefixes_overlap(text, text) to service_role;

-- 4. The series guard, from the rows as #515's for invoice_settings, per series. A series is created
-- unused; from its first issue on its format stays and its number moves only one step past the number
-- an issued invoice of this series holds, in that invoice's year; it stays with its organization and
-- is never deleted while that exists. Its prefix never overlaps another series' of the organization,
-- and it stays active while a kind names it. Refusals: invoice_numbers_fixed, invoice_series_prefix_taken,
-- invoice_series_in_use.
create function app_private.guard_invoice_number_series()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_sequence integer;
begin
  if tg_op = 'DELETE' then
    if old.first_issued_at is null or not exists (
      select 1 from public.organizations organization where organization.id = old.organization_id
    ) then
      return old;
    end if;
    raise exception 'invoice_numbers_fixed';
  end if;
  if tg_op = 'INSERT' then
    if new.first_issued_at is not null then
      raise exception 'invoice_numbers_fixed';
    end if;
  elsif (new.id, new.organization_id) is distinct from (old.id, old.organization_id)
    or (old.first_issued_at is not null and (
      (new.number_prefix, new.number_with_year, new.number_min_digits, new.first_issued_at)
        is distinct from (old.number_prefix, old.number_with_year, old.number_min_digits, old.first_issued_at)))
    or (old.first_issued_at is null and new.first_issued_at is not null and (
      (new.number_prefix, new.number_with_year, new.number_min_digits)
        is distinct from (old.number_prefix, old.number_with_year, old.number_min_digits)))
  then
    raise exception 'invoice_numbers_fixed';
  end if;
  if tg_op = 'UPDATE' and new.first_issued_at is not null
    and (new.next_number, new.number_year, new.first_issued_at)
      is distinct from (old.next_number, old.number_year, old.first_issued_at)
  then
    -- One step past the number an issued invoice of that year holds. The year never goes back: an
    -- earlier year's numbers are issued.
    v_sequence := app_private.next_series_invoice_sequence(old, new.number_year);
    if new.number_year is null or new.number_year < coalesce(old.number_year, new.number_year)
      or new.next_number is distinct from v_sequence + 1
      or not exists (
        select 1 from public.invoices invoice
        where invoice.organization_id = old.organization_id and invoice.series_id = old.id
          and invoice.invoice_number = app_private.format_series_invoice_number(old, new.number_year, v_sequence)
          and invoice.status <> 'entwurf'
          and extract(year from invoice.issue_date) = new.number_year)
    then
      raise exception 'invoice_numbers_fixed';
    end if;
  end if;
  -- Two writers of one organization's prefixes take turns on its invoice_settings row. The update makes
  -- a writer whose snapshot predates the other's commit fail to serialize, under any isolation level.
  -- Every prefix change takes part; only an organization's first series, inserted with it, has none to
  -- meet. An insert that cannot see its organization yet (created in a session not committed) takes part.
  if (tg_op = 'UPDATE' and new.number_prefix is distinct from old.number_prefix) or (tg_op = 'INSERT' and (
    exists (
      select 1 from public.invoice_number_series other
      where other.organization_id = new.organization_id and other.id <> new.id)
    or not exists (
      select 1 from public.organizations organization where organization.id = new.organization_id)
  )) then
    insert into public.invoice_settings (organization_id) values (new.organization_id)
    on conflict (organization_id) do nothing;
    update public.invoice_settings settings set updated_at = settings.updated_at
    where settings.organization_id = new.organization_id;
  end if;
  if (tg_op = 'INSERT' or new.number_prefix is distinct from old.number_prefix) and exists (
    select 1 from public.invoice_number_series other
    where other.organization_id = new.organization_id and other.id <> new.id
      and app_private.invoice_prefixes_overlap(other.number_prefix, new.number_prefix)
  ) then
    raise exception 'invoice_series_prefix_taken';
  end if;
  if tg_op = 'UPDATE' and old.active and not new.active and exists (
    select 1 from public.invoice_kind_series map
    where map.series_id = old.id and map.organization_id = old.organization_id
  ) then
    raise exception 'invoice_series_in_use';
  end if;
  return new;
end;
$$;
revoke all on function app_private.guard_invoice_number_series() from public, anon, authenticated, service_role;
create trigger guard_invoice_number_series before insert or update or delete on public.invoice_number_series
  for each row execute function app_private.guard_invoice_number_series();

-- A kind names an active series of its organization. Refusal: invoice_series_inactive.
create function app_private.guard_invoice_kind_series()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
begin
  -- The previous release's settings form edits the series a plain Rechnung takes under the settings'
  -- version: a move of that kind makes such a form stale, so it never writes into the other series.
  -- The organization's row first, in the order every issue locks it before a series. An upsert fires
  -- the insert trigger before it meets the kind's row, so an insert compares with that row too.
  if new.kind = 'rechnung' and new.series_id is distinct from (
    case when tg_op = 'UPDATE' then old.series_id else (
      select map.series_id from public.invoice_kind_series map
      where map.organization_id = new.organization_id and map.kind = 'rechnung') end
  ) then
    perform 1 from public.invoice_settings settings
    where settings.organization_id = new.organization_id
    for update;
    update public.invoice_settings settings set version = settings.version + 1
    where settings.organization_id = new.organization_id;
  end if;
  -- The write, not only a lock, gives the series row a new version: a deactivation whose snapshot
  -- predates this row's commit fails to serialize instead of committing beside it, under any isolation
  -- level, and one that comes after reads the kind and is refused.
  update public.invoice_number_series series set updated_at = series.updated_at
  where series.id = new.series_id and series.organization_id = new.organization_id and series.active;
  if not found then
    raise exception 'invoice_series_inactive';
  end if;
  return new;
end;
$$;
revoke all on function app_private.guard_invoice_kind_series() from public, anon, authenticated, service_role;
create trigger guard_invoice_kind_series before insert or update on public.invoice_kind_series
  for each row execute function app_private.guard_invoice_kind_series();

-- A new organization starts with „Standard“ for every kind. Security definer: an organization's insert
-- may come from a role without access to the series; no role executes it.
create function app_private.seed_invoice_number_series()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform app_private.start_invoice_number_series(new.id);
  return null;
end;
$$;
revoke all on function app_private.seed_invoice_number_series() from public, anon, authenticated, service_role;
create trigger organizations_seed_invoice_number_series after insert on public.organizations
  for each row execute function app_private.seed_invoice_number_series();

-- The series an invoice of p_kind issues from: a Stornorechnung's is the series of the invoice it
-- cancels, so a cancel stays in its original's series; any other's is its kind's.
create function app_private.invoice_series_id(p_organization_id uuid, p_kind text, p_cancels_invoice_id uuid)
returns uuid
language sql
stable
security invoker
set search_path to ''
as $$
  select case
    when p_cancels_invoice_id is not null then (
      select cancelled.series_id from public.invoices cancelled
      where cancelled.id = p_cancels_invoice_id and cancelled.organization_id = p_organization_id)
    else (
      select map.series_id from public.invoice_kind_series map
      where map.organization_id = p_organization_id and map.kind = p_kind)
  end;
$$;
revoke all on function app_private.invoice_series_id(uuid, text, uuid) from public, anon, authenticated;
grant execute on function app_private.invoice_series_id(uuid, text, uuid) to service_role;

-- Every issue, whoever writes, writes the organization's invoice_settings row before the release and
-- Schlussrechnung guards read under it (triggers fire by name, claim_ before guard_), and is refused
-- without it, as R4's series row required one. The write, not only a lock, makes an issue whose
-- snapshot predates another issue's commit fail to serialize, also when the two take different series,
-- as R4's one series row did. Refusal: invoice_number_moved.
create function app_private.claim_invoice_numbering()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
begin
  update public.invoice_settings settings set updated_at = settings.updated_at
  where settings.organization_id = new.organization_id;
  if not found then
    raise exception 'invoice_number_moved';
  end if;
  return new;
end;
$$;
revoke all on function app_private.claim_invoice_numbering() from public, anon, authenticated, service_role;
create trigger claim_invoice_numbering before update on public.invoices
  for each row when (old.status = 'entwurf' and new.status <> 'entwurf')
  execute function app_private.claim_invoice_numbering();

-- An issue names its series, whoever writes: after every guard (take_ after guard_), under the series'
-- row lock, which issue_invoice holds already. A series a draft names is replaced here.
create function app_private.take_invoice_series()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
begin
  new.series_id := app_private.invoice_series_id(new.organization_id, new.kind, new.cancels_invoice_id);
  perform 1 from public.invoice_number_series series
  where series.id = new.series_id and series.organization_id = new.organization_id
  for update;
  return new;
end;
$$;
revoke all on function app_private.take_invoice_series() from public, anon, authenticated, service_role;
create trigger take_invoice_series before update on public.invoices
  for each row when (old.status = 'entwurf' and new.status <> 'entwurf')
  execute function app_private.take_invoice_series();

-- As in 20270502090000_prove_each_invoice_issue_and_cancel_from_its_rows.sql, for the invoice's own
-- series: the issue took that series' next number in a year the series has not left, and the series
-- steps past it. Refusal: invoice_number_moved.
create or replace function app_private.advance_invoice_series()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_series public.invoice_number_series;
  v_year constant integer := extract(year from new.issue_date)::integer;
  v_sequence integer;
begin
  select * into v_series from public.invoice_number_series series
  where series.id = new.series_id and series.organization_id = new.organization_id
  for update;
  v_sequence := app_private.next_series_invoice_sequence(v_series, v_year);
  if v_series.id is null or v_year < coalesce(v_series.number_year, v_year)
    or v_sequence >= 999999999
    or new.invoice_number is distinct from app_private.format_series_invoice_number(v_series, v_year, v_sequence)
  then
    raise exception 'invoice_number_moved';
  end if;
  update public.invoice_number_series series set
    next_number = v_sequence + 1,
    number_year = v_year,
    first_issued_at = coalesce(series.first_issued_at, now()),
    -- The first issue fixes the series: a form opened before it is stale.
    version = series.version + case when series.first_issued_at is null then 1 else 0 end
  where series.id = v_series.id;
  return null;
end;
$$;

-- 5. As in 20270502090000_prove_each_invoice_issue_and_cancel_from_its_rows.sql, with the next number of the
-- series the invoice issues from: its kind's, or a Stornorechnung's original's. Refusals: those there and
-- invoice_series_missing.
create or replace function public.issue_invoice(
  p_actor_id uuid,
  p_organization_id uuid,
  p_invoice_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_snapshot jsonb,
  p_expected_number text,
  p_expected_issue_date date,
  p_original_document_id uuid default null,
  p_original_storage_path text default null,
  p_original_file_name text default null,
  p_original_size_bytes bigint default null,
  p_original_content_hash text default null
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_earlier public.invoice_events;
  v_invoice public.invoices;
  v_series public.invoice_number_series;
  v_issue_date date;
  v_year integer;
  v_sequence integer;
  v_number text;
begin
  if p_actor_id is null or p_organization_id is null or p_invoice_id is null or p_attempt_key is null
    or p_expected_version is null or jsonb_typeof(p_snapshot) is distinct from 'object'
    or jsonb_typeof(p_snapshot -> 'profile') is distinct from 'object'
    or jsonb_typeof(p_snapshot -> 'buyer') is distinct from 'object'
    or jsonb_typeof(p_snapshot -> 'files') is distinct from 'object'
    or p_expected_number is null or p_expected_issue_date is null
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_earlier := app_private.invoice_attempt(p_organization_id, p_actor_id, p_attempt_key);
  if v_earlier.id is not null then
    if v_earlier.event_type <> 'issued' or v_earlier.invoice_id <> p_invoice_id then
      raise exception 'invalid_input';
    end if;
    return v_earlier.payload || jsonb_build_object('version', v_earlier.version,
      'originalDocumentId', (select invoice.original_document_id from public.invoices invoice
        where invoice.id = p_invoice_id and invoice.organization_id = p_organization_id));
  end if;
  v_invoice := app_private.lock_invoice_draft(p_organization_id, p_invoice_id, p_expected_version);
  if v_invoice.service_start is null or not exists (
    select 1 from public.invoice_lines line
    where line.invoice_id = v_invoice.id and line.organization_id = p_organization_id
  ) then
    raise exception 'invoice_incomplete';
  end if;

  -- The organization's lock first, as every issue, cancel and series change takes it, then the row of the
  -- series this invoice issues from.
  insert into public.invoice_settings (organization_id) values (p_organization_id)
  on conflict (organization_id) do nothing;
  perform 1 from public.invoice_settings settings where settings.organization_id = p_organization_id for update;
  select * into v_series from public.invoice_number_series series
  where series.id = app_private.invoice_series_id(p_organization_id, v_invoice.kind, v_invoice.cancels_invoice_id)
    and series.organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'invoice_series_missing';
  end if;
  -- The day once the lock is held, not when the transaction began: an issue that waited across
  -- midnight on New Year's Eve must not write the series back to the old year.
  v_issue_date := (clock_timestamp() at time zone 'Europe/Berlin')::date;
  v_year := extract(year from v_issue_date)::integer;
  v_sequence := app_private.next_series_invoice_sequence(v_series, v_year);
  v_number := app_private.format_series_invoice_number(v_series, v_year, v_sequence);
  if v_sequence >= 999999999 then
    raise exception 'invoice_numbers_exhausted';
  end if;
  if v_number is distinct from p_expected_number or v_issue_date is distinct from p_expected_issue_date then
    raise exception 'invoice_number_moved';
  end if;

  insert into public.invoice_events (
    organization_id, invoice_id, event_type, status, version, payload, actor_id, attempt_key
  ) values (
    p_organization_id, v_invoice.id, 'issued', 'ausgestellt', v_invoice.version + 1,
    jsonb_build_object('invoiceNumber', v_number, 'issueDate', v_issue_date,
      'grossCents', v_invoice.gross_cents),
    p_actor_id, p_attempt_key
  );
  update public.invoices invoice set
    status = 'ausgestellt',
    invoice_number = v_number,
    issue_date = v_issue_date,
    issued_at = now(),
    issued_by = p_actor_id,
    issue_snapshot = p_snapshot,
    logo_storage_path = p_snapshot #>> '{files,logo,path}',
    stationery_first_storage_path = p_snapshot #>> '{files,stationery_first,path}',
    stationery_following_storage_path = p_snapshot #>> '{files,stationery_following,path}',
    version = invoice.version + 1,
    updated_by = p_actor_id,
    updated_at = now()
  where invoice.id = v_invoice.id and invoice.organization_id = p_organization_id
    and invoice.version = p_expected_version;

  if p_original_document_id is not null then
    perform public.register_invoice_original(p_actor_id, p_organization_id, v_invoice.id, p_original_document_id,
      p_original_storage_path, p_original_file_name, p_original_size_bytes, p_original_content_hash);
  end if;
  return jsonb_build_object('invoiceNumber', v_number, 'issueDate', v_issue_date,
    'grossCents', v_invoice.gross_cents, 'version', v_invoice.version + 1,
    'originalDocumentId', p_original_document_id);
end;
$$;
revoke all on function public.issue_invoice(uuid, uuid, uuid, integer, uuid, jsonb, text, date, uuid, text, text, bigint, text)
  from public, anon, authenticated;
grant execute on function public.issue_invoice(uuid, uuid, uuid, integer, uuid, jsonb, text, date, uuid, text, text, bigint, text)
  to service_role;

-- As in 20270502090000_prove_each_invoice_issue_and_cancel_from_its_rows.sql, with the next number of the
-- series the cancelled invoice took. Refusals: those there and invoice_series_missing.
create or replace function public.cancel_invoice(
  p_actor_id uuid,
  p_organization_id uuid,
  p_invoice_id uuid,
  p_attempt_key uuid,
  p_reason text,
  p_correct boolean,
  p_expected_number text,
  p_expected_issue_date date,
  p_original_document_id uuid default null,
  p_original_storage_path text default null,
  p_original_file_name text default null,
  p_original_size_bytes bigint default null,
  p_original_content_hash text default null
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_reason text := btrim(p_reason);
  v_earlier public.invoice_events;
  v_original public.invoices;
  v_storno_id uuid;
  v_issued jsonb;
  v_correction_id uuid;
  v_parties public.work_billing_parties;
  v_series public.invoice_number_series;
  v_issue_date date;
  v_year integer;
  v_sequence integer;
  v_number text;
  v_answer jsonb;
begin
  if p_actor_id is null or p_organization_id is null or p_invoice_id is null or p_attempt_key is null
    or p_correct is null or coalesce(v_reason, '') = '' or char_length(v_reason) > 500
    or p_expected_number is null or p_expected_issue_date is null
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_earlier := app_private.invoice_attempt(p_organization_id, p_actor_id, p_attempt_key);
  if v_earlier.id is not null then
    if v_earlier.event_type <> 'cancelled' or v_earlier.invoice_id <> p_invoice_id then
      raise exception 'invalid_input';
    end if;
    return v_earlier.payload || jsonb_build_object('originalDocumentId', (
      select storno.original_document_id from public.invoices storno
      where storno.id = (v_earlier.payload ->> 'stornoId')::uuid and storno.organization_id = p_organization_id
    ));
  end if;
  -- The invoice's work before the invoice: deleting a work locks its row, then clears the invoice's
  -- reference, and the Stornorechnung and correction take this key share for the same reference below,
  -- so taking it only after the invoice's lock could deadlock with that deletion. The read without a
  -- lock names the work; after the invoice's lock a reference is the same or, its work deleted, cleared.
  select * into v_original from public.invoices invoice
  where invoice.id = p_invoice_id and invoice.organization_id = p_organization_id;
  perform 1 from public.projects project
  where project.id = v_original.project_id and project.organization_id = p_organization_id
  for key share;
  perform 1 from public.service_cases service_case
  where service_case.id = v_original.service_case_id and service_case.organization_id = p_organization_id
  for key share;
  perform 1 from public.jobs job
  where job.id = v_original.job_id and job.organization_id = p_organization_id
  for key share;
  select * into v_original from public.invoices invoice
  where invoice.id = p_invoice_id and invoice.organization_id = p_organization_id
  for update;
  if not found then raise exception 'invoice_not_found'; end if;
  if v_original.status = 'entwurf' then raise exception 'invoice_not_issued'; end if;
  if v_original.status = 'storniert' then raise exception 'invoice_cancelled'; end if;
  if v_original.cancels_invoice_id is not null then raise exception 'invoice_is_storno'; end if;
  if v_original.gross_cents < 0 then raise exception 'invoice_not_cancellable'; end if;
  -- The organization's lock and the row of the original's series, which issue_invoice takes again below,
  -- hold the number checked here.
  perform 1 from public.invoice_settings settings where settings.organization_id = p_organization_id for update;
  select * into v_series from public.invoice_number_series series
  where series.id = v_original.series_id and series.organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'invoice_series_missing';
  end if;
  -- The day once the lock is held, as issue_invoice reads it, not when the transaction began.
  v_issue_date := (clock_timestamp() at time zone 'Europe/Berlin')::date;
  v_year := extract(year from v_issue_date)::integer;
  v_sequence := app_private.next_series_invoice_sequence(v_series, v_year);
  -- A used-up series has no number for the Stornorechnung; the server sends an empty number then.
  if v_sequence >= 999999999 then
    raise exception 'invoice_numbers_exhausted';
  end if;
  v_number := app_private.format_series_invoice_number(v_series, v_year, v_sequence);
  if v_issue_date is distinct from p_expected_issue_date or v_number is distinct from p_expected_number then
    raise exception 'invoice_number_moved';
  end if;

  v_storno_id := gen_random_uuid();
  v_correction_id := case when p_correct then gen_random_uuid() end;
  v_answer := jsonb_build_object(
    'stornoId', v_storno_id,
    'stornoNumber', v_number,
    'issueDate', v_issue_date,
    'correctionId', v_correction_id
  );
  insert into public.invoice_events (
    organization_id, invoice_id, event_type, status, version, payload, actor_id, attempt_key
  ) values (
    p_organization_id, v_original.id, 'cancelled', 'storniert', v_original.version, v_answer,
    p_actor_id, p_attempt_key
  );

  insert into public.invoices (
    id, organization_id, client_id, recipient_client_id, job_id, project_id, service_case_id,
    service_start, service_end, payment_due_days, order_reference, buyer_reference,
    line_net_cents, tax_cents, gross_cents, cancels_invoice_id, cancellation_reason, created_by, updated_by
  ) values (
    v_storno_id, p_organization_id, v_original.client_id, v_original.recipient_client_id, v_original.job_id,
    v_original.project_id, v_original.service_case_id, v_original.service_start, v_original.service_end,
    0, v_original.order_reference, v_original.buyer_reference,
    -v_original.line_net_cents, -v_original.tax_cents, -v_original.gross_cents,
    v_original.id, v_reason, p_actor_id, p_actor_id
  );
  -- Negating the quantity negates each line amount and each tax sum exactly:
  -- the line rule rounds half away from zero, symmetric around zero.
  insert into public.invoice_lines (
    organization_id, invoice_id, position, name, description, quantity, unit, unit_price_cents,
    price_quantity, tax_category, tax_rate_basis_points, net_cents, leistung_id, item_id
  )
  select p_organization_id, v_storno_id, line.position, line.name, line.description, -line.quantity, line.unit,
    line.unit_price_cents, line.price_quantity, line.tax_category, line.tax_rate_basis_points, -line.net_cents,
    line.leistung_id, line.item_id
  from public.invoice_lines line
  where line.invoice_id = v_original.id and line.organization_id = p_organization_id;
  insert into public.invoice_events (
    organization_id, invoice_id, event_type, status, version, payload, actor_id, attempt_key
  ) values (
    p_organization_id, v_storno_id, 'created', 'entwurf', 1,
    jsonb_build_object('cancelsInvoiceId', v_original.id), p_actor_id, gen_random_uuid()
  );
  v_issued := public.issue_invoice(
    p_actor_id, p_organization_id, v_storno_id, 1, gen_random_uuid(), v_original.issue_snapshot,
    p_expected_number, p_expected_issue_date, p_original_document_id, p_original_storage_path,
    p_original_file_name, p_original_size_bytes, p_original_content_hash
  );

  if p_correct then
    if coalesce(v_original.job_id, v_original.project_id, v_original.service_case_id) is not null then
      v_parties := app_private.current_work_billing_parties(p_organization_id,
        coalesce(v_original.job_id, v_original.project_id, v_original.service_case_id));
    end if;
    insert into public.invoices (
      id, organization_id, client_id, recipient_client_id, job_id, project_id, service_case_id,
      service_start, service_end, payment_due_days, discount_days, discount_basis_points,
      order_reference, buyer_reference, opening_text, closing_text,
      line_net_cents, tax_cents, gross_cents, corrects_invoice_id, created_by, updated_by
    ) values (
      v_correction_id, p_organization_id, v_original.client_id,
      case when v_parties.client_id = v_original.client_id then v_parties.recipient_client_id
        else v_original.client_id end,
      v_original.job_id, v_original.project_id, v_original.service_case_id, v_original.service_start,
      v_original.service_end, v_original.payment_due_days, v_original.discount_days, v_original.discount_basis_points,
      v_original.order_reference, v_original.buyer_reference, v_original.opening_text, v_original.closing_text,
      v_original.line_net_cents, v_original.tax_cents, v_original.gross_cents, v_original.id,
      p_actor_id, p_actor_id
    );
    insert into public.invoice_lines (
      organization_id, invoice_id, position, name, description, quantity, unit, unit_price_cents,
      price_quantity, tax_category, tax_rate_basis_points, net_cents, leistung_id, item_id
    )
    select p_organization_id, v_correction_id, line.position, line.name, line.description, line.quantity,
      line.unit, line.unit_price_cents, line.price_quantity, line.tax_category, line.tax_rate_basis_points,
      line.net_cents, line.leistung_id, line.item_id
    from public.invoice_lines line
    where line.invoice_id = v_original.id and line.organization_id = p_organization_id;
    insert into public.invoice_events (
      organization_id, invoice_id, event_type, status, version, payload, actor_id, attempt_key
    ) values (
      p_organization_id, v_correction_id, 'created', 'entwurf', 1,
      jsonb_build_object('correctsInvoiceId', v_original.id), p_actor_id, gen_random_uuid()
    );
  end if;

  update public.invoices invoice set status = 'storniert'
  where invoice.id = v_original.id and invoice.organization_id = p_organization_id;
  return v_answer || jsonb_build_object('originalDocumentId', v_issued -> 'originalDocumentId');
end;
$$;
revoke all on function public.cancel_invoice(uuid, uuid, uuid, uuid, text, boolean, text, date, uuid, text, text, bigint, text)
  from public, anon, authenticated;
grant execute on function public.cancel_invoice(uuid, uuid, uuid, uuid, text, boolean, text, date, uuid, text, text, bigint, text)
  to service_role;

-- The number p_invoice_id's issue would take now, as the server checks it before the issue: a draft's
-- from its kind's series, an issued invoice's Stornorechnung's from the invoice's own. Null for no invoice
-- of the organization, a null number for a used-up series. With the release setting, which the issue and
-- cancel actions read with it.
create function public.get_invoice_next_number(p_organization_id uuid, p_invoice_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path to ''
as $$
declare
  v_series public.invoice_number_series;
  v_year constant integer := extract(year from (clock_timestamp() at time zone 'Europe/Berlin'))::integer;
  v_sequence integer;
begin
  select series.* into v_series
  from public.invoices invoice
  join public.invoice_number_series series
    on series.organization_id = invoice.organization_id
    and series.id = case when invoice.status = 'entwurf'
      then app_private.invoice_series_id(invoice.organization_id, invoice.kind, invoice.cancels_invoice_id)
      else invoice.series_id end
  where invoice.id = p_invoice_id and invoice.organization_id = p_organization_id;
  if not found then
    return null;
  end if;
  v_sequence := app_private.next_series_invoice_sequence(v_series, v_year);
  return jsonb_build_object(
    'nextInvoiceNumber', case when v_sequence < 999999999
      then app_private.format_series_invoice_number(v_series, v_year, v_sequence) end,
    'releaseRequired', coalesce((
      select settings.release_required from public.invoice_settings settings
      where settings.organization_id = p_organization_id), false)
  );
end;
$$;
revoke all on function public.get_invoice_next_number(uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_invoice_next_number(uuid, uuid) to service_role;

-- 6. The organization's series, oldest first, each with the number its next invoice issued today takes,
-- and the series of each kind.
create function public.get_invoice_number_series(p_organization_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path to ''
as $$
  -- Keep every preview and the form's year on the same side of midnight.
  with business_year as materialized (
    select extract(year from (clock_timestamp() at time zone 'Europe/Berlin'))::integer as year
  )
  select jsonb_build_object(
    'series', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', series.id,
        'name', series.name,
        'numberPrefix', series.number_prefix,
        'numberWithYear', series.number_with_year,
        'numberMinDigits', series.number_min_digits,
        'nextNumber', next.sequence,
        -- None once issue_invoice refuses the sequence: a used-up series advertises no number.
        'nextInvoiceNumber', case when next.sequence < 999999999
          then app_private.format_series_invoice_number(series, business_year.year, next.sequence) end,
        'numbersFixed', series.first_issued_at is not null,
        'active', series.active,
        'version', series.version
      ) order by series.created_at, series.id)
      from public.invoice_number_series series
      cross join lateral (
        select app_private.next_series_invoice_sequence(series, business_year.year) as sequence
      ) next
      where series.organization_id = p_organization_id), '[]'::jsonb),
    'kinds', coalesce((
      select jsonb_object_agg(map.kind, map.series_id) from public.invoice_kind_series map
      where map.organization_id = p_organization_id), '{}'::jsonb),
    -- The Berlin year the previews are for; a save of a series read in another year is refused.
    'numberYear', business_year.year
  )
  from business_year;
$$;
revoke all on function public.get_invoice_number_series(uuid) from public, anon, authenticated;
grant execute on function public.get_invoice_number_series(uuid) to service_role;

-- An Admin's change of the series or the kinds: under the organization's lock, which every issue and
-- cancel takes first, so no issue reads a half-changed series or kind. Refusal: not_authorized.
create function app_private.lock_invoice_numbering(p_organization_id uuid, p_actor_id uuid)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if not app_private.invoice_admin(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  insert into public.invoice_settings (organization_id) values (p_organization_id)
  on conflict (organization_id) do nothing;
  perform 1 from public.invoice_settings settings where settings.organization_id = p_organization_id for update;
end;
$$;
revoke all on function app_private.lock_invoice_numbering(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.lock_invoice_numbering(uuid, uuid) to service_role;

-- Adds a series (p_series_id null) or saves one from p_expected_version. p_series holds name,
-- numberPrefix, numberWithYear, numberMinDigits, nextNumber, numberYear and active. A series with an
-- issued invoice keeps its format and number: only its name and whether it is active change. Admin only.
-- Answers the series' id and version. Refusals: invalid_input, not_authorized, invoice_series_not_found,
-- stale_version, invoice_year_changed, invoice_series_name_taken, and those of the series guard.
create function public.save_invoice_number_series(
  p_actor_id uuid,
  p_organization_id uuid,
  p_series_id uuid,
  p_expected_version integer,
  p_series jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_series public.invoice_number_series;
  v_name text := btrim(p_series ->> 'name');
  v_year integer;
begin
  if p_actor_id is null or p_organization_id is null or jsonb_typeof(p_series) is distinct from 'object'
    or (p_series_id is null) <> (p_expected_version is null)
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_invoice_numbering(p_organization_id, p_actor_id);
  if p_series_id is not null then
    select * into v_series from public.invoice_number_series series
    where series.id = p_series_id and series.organization_id = p_organization_id
    for update;
    if not found then raise exception 'invoice_series_not_found'; end if;
    if v_series.version <> p_expected_version then raise exception 'stale_version'; end if;
  end if;
  -- The Berlin year once the locks are held, not when the transaction began: a save that waited across
  -- New Year's midnight is checked against the new year. A year-based series read in another year (a
  -- form opened before that midnight) is read again.
  v_year := extract(year from (clock_timestamp() at time zone 'Europe/Berlin'))::integer;
  if v_series.first_issued_at is null and (p_series ->> 'numberWithYear')::boolean
    and (p_series ->> 'numberYear')::integer is distinct from v_year
  then
    raise exception 'invoice_year_changed';
  end if;
  if exists (
    select 1 from public.invoice_number_series other
    where other.organization_id = p_organization_id and other.id is distinct from p_series_id
      and lower(other.name) = lower(v_name)
  ) then
    raise exception 'invoice_series_name_taken';
  end if;
  if p_series_id is null then
    insert into public.invoice_number_series (
      organization_id, name, number_prefix, number_with_year, number_min_digits, next_number, number_year, active,
      created_by, updated_by
    ) values (
      p_organization_id, v_name, p_series ->> 'numberPrefix', (p_series ->> 'numberWithYear')::boolean,
      (p_series ->> 'numberMinDigits')::integer, (p_series ->> 'nextNumber')::integer, v_year,
      (p_series ->> 'active')::boolean, p_actor_id, p_actor_id
    )
    returning * into v_series;
  else
    update public.invoice_number_series series set
      name = v_name,
      number_prefix = case when series.first_issued_at is null
        then p_series ->> 'numberPrefix' else series.number_prefix end,
      number_with_year = case when series.first_issued_at is null
        then (p_series ->> 'numberWithYear')::boolean else series.number_with_year end,
      number_min_digits = case when series.first_issued_at is null
        then (p_series ->> 'numberMinDigits')::integer else series.number_min_digits end,
      next_number = case when series.first_issued_at is null
        then (p_series ->> 'nextNumber')::integer else series.next_number end,
      number_year = case when series.first_issued_at is null then v_year else series.number_year end,
      active = (p_series ->> 'active')::boolean,
      version = series.version + 1,
      updated_by = p_actor_id,
      updated_at = now()
    where series.id = p_series_id and series.organization_id = p_organization_id
    returning * into v_series;
  end if;
  return jsonb_build_object('id', v_series.id, 'version', v_series.version);
end;
$$;
revoke all on function public.save_invoice_number_series(uuid, uuid, uuid, integer, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_invoice_number_series(uuid, uuid, uuid, integer, jsonb) to service_role;

-- Removes an unused series no kind names, from p_expected_version. Admin only. Refusals: invalid_input,
-- not_authorized, invoice_series_not_found, stale_version, invoice_numbers_fixed, invoice_series_in_use.
create function public.delete_invoice_number_series(
  p_actor_id uuid,
  p_organization_id uuid,
  p_series_id uuid,
  p_expected_version integer
)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_series public.invoice_number_series;
begin
  if p_actor_id is null or p_organization_id is null or p_series_id is null or p_expected_version is null then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_invoice_numbering(p_organization_id, p_actor_id);
  select * into v_series from public.invoice_number_series series
  where series.id = p_series_id and series.organization_id = p_organization_id
  for update;
  if not found then raise exception 'invoice_series_not_found'; end if;
  if v_series.version <> p_expected_version then raise exception 'stale_version'; end if;
  if v_series.first_issued_at is not null then raise exception 'invoice_numbers_fixed'; end if;
  if exists (
    select 1 from public.invoice_kind_series map
    where map.series_id = p_series_id and map.organization_id = p_organization_id
  ) then
    raise exception 'invoice_series_in_use';
  end if;
  delete from public.invoice_number_series series
  where series.id = p_series_id and series.organization_id = p_organization_id;
end;
$$;
revoke all on function public.delete_invoice_number_series(uuid, uuid, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.delete_invoice_number_series(uuid, uuid, uuid, integer) to service_role;

-- Sets the series of every kind from p_kinds ({ "<kind>": "<series id>" } for all four kinds); one series
-- may serve several. The whole choice is saved at once, so the last save stands. A move of plain
-- Rechnungen steps the settings' version (the guard of the kinds), which the organization's row,
-- inserted under the lock here, carries. Admin only. Refusals:
-- invalid_input, not_authorized, invoice_series_inactive (not an active series of the organization).
create function public.set_invoice_kind_series(p_actor_id uuid, p_organization_id uuid, p_kinds jsonb)
returns void
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_kinds constant text[] := array['rechnung', 'anzahlungsrechnung', 'abschlagsrechnung', 'schlussrechnung'];
begin
  if p_actor_id is null or p_organization_id is null or jsonb_typeof(p_kinds) is distinct from 'object'
    or not (p_kinds ?& v_kinds) or (select count(*) from jsonb_object_keys(p_kinds)) <> cardinality(v_kinds)
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_invoice_numbering(p_organization_id, p_actor_id);
  insert into public.invoice_kind_series (organization_id, kind, series_id)
  select p_organization_id, kind.kind, (p_kinds ->> kind.kind)::uuid
  from unnest(v_kinds) as kind(kind)
  on conflict (organization_id, kind) do update set series_id = excluded.series_id;
end;
$$;
revoke all on function public.set_invoice_kind_series(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.set_invoice_kind_series(uuid, uuid, jsonb) to service_role;

-- As in 20270902090000_require_an_admin_release_for_invoices.sql, with the series a plain Rechnung takes.
-- Includes all own series and kind choices, so the settings page needs only this read.
create or replace function public.get_invoice_settings(p_organization_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path to ''
as $$
declare
  v_settings public.invoice_settings;
  v_series public.invoice_number_series;
  v_version integer := 0;
  v_numbering constant jsonb := public.get_invoice_number_series(p_organization_id);
  v_year constant integer := (v_numbering ->> 'numberYear')::integer;
  v_sequence integer;
begin
  select * into v_settings from public.invoice_settings settings
  where settings.organization_id = p_organization_id;
  if found then
    v_version := v_settings.version;
  else
    v_settings.payment_due_days := 14;
  end if;
  select series.* into v_series from public.invoice_kind_series map
  join public.invoice_number_series series
    on series.id = map.series_id and series.organization_id = map.organization_id
  where map.organization_id = p_organization_id and map.kind = 'rechnung';
  v_sequence := app_private.next_series_invoice_sequence(v_series, v_year);
  return jsonb_build_object(
    'version', v_version,
    'numberPrefix', v_series.number_prefix,
    'numberWithYear', v_series.number_with_year,
    'numberMinDigits', v_series.number_min_digits,
    'nextNumber', v_sequence,
    -- None once issue_invoice refuses the sequence: an exhausted series advertises no number.
    'nextInvoiceNumber', case when v_sequence < 999999999
      then app_private.format_series_invoice_number(v_series, v_year, v_sequence) end,
    -- The Berlin year the preview is for; a save of the series read in another year is refused.
    'numberYear', v_year,
    'numbersFixed', v_series.first_issued_at is not null,
    'paymentDueDays', v_settings.payment_due_days,
    'discountDays', v_settings.discount_days,
    'discountBasisPoints', v_settings.discount_basis_points,
    'releaseRequired', coalesce(v_settings.release_required, false),
    'numbering', v_numbering
  );
end;
$$;

-- As in 20270205090000_issue_invoices_with_gapless_numbers.sql: saves the default terms from
-- p_expected_version (0: none saved yet). p_settings holds paymentDueDays, discountDays and
-- discountBasisPoints and, as R4's form sends them, numberPrefix, numberWithYear, numberMinDigits,
-- nextNumber and numberYear, which change the series a plain Rechnung takes while it is unused.
-- Admin only. Returns the new version. Refusals: invalid_input, not_authorized, stale_version,
-- invoice_year_changed, and those of the series guard.
create or replace function public.save_invoice_settings(
  p_actor_id uuid,
  p_organization_id uuid,
  p_expected_version integer,
  p_settings jsonb
)
returns integer
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_settings public.invoice_settings;
  v_series public.invoice_number_series;
  v_version integer;
  v_year integer;
begin
  if p_actor_id is null or p_organization_id is null or p_expected_version is null
    or jsonb_typeof(p_settings) is distinct from 'object'
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if not app_private.invoice_admin(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  select * into v_settings from public.invoice_settings settings
  where settings.organization_id = p_organization_id
  for update;
  -- The settings row first, then the series, in the order every issue locks them.
  if v_settings.organization_id is null then
    if p_expected_version <> 0 then raise exception 'stale_version'; end if;
    insert into public.invoice_settings (
      organization_id, payment_due_days, discount_days, discount_basis_points, updated_by
    ) values (
      p_organization_id, (p_settings ->> 'paymentDueDays')::integer, (p_settings ->> 'discountDays')::integer,
      (p_settings ->> 'discountBasisPoints')::integer, p_actor_id
    )
    on conflict (organization_id) do nothing
    returning version into v_version;
    -- Another session saved or issued first.
    if v_version is null then raise exception 'stale_version'; end if;
  else
    if v_settings.version <> p_expected_version then raise exception 'stale_version'; end if;
    update public.invoice_settings settings set
      payment_due_days = (p_settings ->> 'paymentDueDays')::integer,
      discount_days = (p_settings ->> 'discountDays')::integer,
      discount_basis_points = (p_settings ->> 'discountBasisPoints')::integer,
      version = settings.version + 1,
      updated_by = p_actor_id,
      updated_at = now()
    where settings.organization_id = p_organization_id
    returning settings.version into v_version;
  end if;
  if p_settings ? 'numberPrefix' then
    select series.* into v_series from public.invoice_kind_series map
    join public.invoice_number_series series
      on series.id = map.series_id and series.organization_id = map.organization_id
    where map.organization_id = p_organization_id and map.kind = 'rechnung'
    for update of series;
    -- The Berlin year once the locks are held, as save_invoice_number_series reads it. A year-based series
    -- read in another year (a form opened before New Year's midnight) is read again.
    v_year := extract(year from (clock_timestamp() at time zone 'Europe/Berlin'))::integer;
    if (p_settings ->> 'numberWithYear')::boolean and v_series.first_issued_at is null
      and (p_settings ->> 'numberYear')::integer is distinct from v_year
    then
      raise exception 'invoice_year_changed';
    end if;
  end if;
  if v_series.first_issued_at is null and v_series.id is not null then
    update public.invoice_number_series series set
      number_prefix = p_settings ->> 'numberPrefix',
      number_with_year = (p_settings ->> 'numberWithYear')::boolean,
      number_min_digits = (p_settings ->> 'numberMinDigits')::integer,
      next_number = (p_settings ->> 'nextNumber')::integer,
      number_year = v_year,
      version = series.version + 1,
      updated_by = p_actor_id,
      updated_at = now()
    where series.id = v_series.id;
  end if;
  return v_version;
end;
$$;
