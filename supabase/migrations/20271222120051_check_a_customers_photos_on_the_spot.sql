-- A program checks each photo of „Fotos vor der Fahrt“ once and keeps what it read (werk-flow/werkflow-planning#1278).
--
-- 1. photo_case_files gets the check's result: whether the wanted thing is readable, and from a readable type plate or
--    display its data. No result means that the check is missing: it failed, ran out of time or budget, or never ran.
-- 2. photo_cases gets the motifs the customer was asked to photograph again, so each is asked for once, also after its
--    row was replaced.
-- 3. app_private.reserve_organization_ai_run holds budget for a run without a thread or a person. It counts like
--    public.reserve_ai_run, against the same monthly budget under the same lock, but does not ask for the chat's
--    switch: the caller answers for its own release. The ledger's functions stay as they are.
-- 4. start_photo_check and save_photo_check, each under the lock of the link's case. note_photo_case_files also keeps
--    photo_cases.checked_at.
--
-- Expand-only: new columns, a NOT VALID check and new functions; note_photo_case_files keeps its signature and does
-- the same for photos without a result, the only ones the previous build stores.
--
-- Prevention: Tier 1 (the check and the grants), Tier 2 supabase/tests/photo_cases.sql.

alter table public.photo_case_files
  add column readability text,
  add column manufacturer text,
  add column model text,
  add column built_year smallint,
  add column error_code text;
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build does not know photo_case_files, and the one that stores a photo writes none of these columns
alter table public.photo_case_files
  add constraint photo_case_files_check_bounded check (
    readability in ('lesbar', 'unscharf', 'zu_dunkel', 'spiegelt', 'abgeschnitten', 'nicht_zu_sehen')
    and length(manufacturer) between 1 and 60
    and length(model) between 1 and 60
    and built_year between 1950 and 2100
    and length(error_code) between 1 and 20
    and (readability is not distinct from 'lesbar' or num_nonnulls(manufacturer, model, built_year, error_code) = 0)
  ) not valid;

-- Each as topic/slot.
alter table public.photo_cases add column asked_again text[] not null default '{}';

-- Holds p_reserve_micro_usd for a run of the organization that belongs to no thread and no person. Verdicts:
-- 'reserved', 'budget_exhausted', and 'repeated' for a key that has its run already.
create function app_private.reserve_organization_ai_run(
  p_organization_id uuid, p_idempotency_key text, p_reserve_micro_usd bigint
)
returns table (run_id uuid, verdict text)
language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  v_budget bigint;
  v_month_start timestamptz;
  v_committed bigint;
  v_run_id uuid;
begin
  if p_reserve_micro_usd is null or p_reserve_micro_usd <= 0 then
    raise exception 'ai_reservation_invalid';
  end if;
  -- The settings row lock orders the organization's reservations, the chat's too. An organization that never opened
  -- the chat's settings gets its row here: the default budget, and the chat stays off.
  insert into public.ai_organization_settings (organization_id) values (p_organization_id)
  on conflict (organization_id) do nothing;
  select settings.monthly_budget_micro_eur into v_budget from public.ai_organization_settings settings
  where settings.organization_id = p_organization_id
  for update;
  v_month_start := date_trunc('month', clock_timestamp() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin';

  if exists (
    select 1 from public.ai_runs run
    where run.organization_id = p_organization_id and run.idempotency_key = p_idempotency_key
  ) then
    return query select null::uuid, 'repeated'::text;
    return;
  end if;

  -- The month's recorded cost, and what each open run holds beyond its own.
  select
    coalesce((
      select sum(attempt.cost_micro_usd) from public.ai_run_attempts attempt
      where attempt.organization_id = p_organization_id and attempt.created_at >= v_month_start
    ), 0)
    + coalesce((
      select sum(greatest(run.reserved_micro_usd - coalesce(recorded.cost, 0), 0))
      from public.ai_runs run
      left join lateral (
        select sum(attempt.cost_micro_usd) as cost from public.ai_run_attempts attempt
        where attempt.run_id = run.id and attempt.organization_id = p_organization_id
          and attempt.created_at >= v_month_start
      ) recorded on true
      where run.organization_id = p_organization_id and run.status = 'reserved'
    ), 0)
  into v_committed;
  -- 1 USD counts as 1 EUR.
  if v_committed + p_reserve_micro_usd > v_budget then
    return query select null::uuid, 'budget_exhausted'::text;
    return;
  end if;

  insert into public.ai_runs (organization_id, idempotency_key, reserved_micro_usd)
  values (p_organization_id, p_idempotency_key, p_reserve_micro_usd)
  returning id into v_run_id;
  return query select v_run_id, 'reserved'::text;
end;
$$;
revoke all on function app_private.reserve_organization_ai_run(uuid, text, bigint) from public, anon, authenticated;
grant execute on function app_private.reserve_organization_ai_run(uuid, text, bigint) to service_role;

-- Reserves the one check of a stored photo and names what it shows. The run's key starts with photo-check:, which
-- tells its cost apart from the chat's. Verdicts: those of the reservation, and 'photo_missing' for a photo the case
-- does not hold, such as one of another case. Refusals: photo_link_invalid, photo_case_received.
create function public.start_photo_check(
  p_organization_id uuid, p_link_hash text, p_file_id uuid, p_reserve_micro_usd bigint
)
returns table (verdict text, run_id uuid, topic text, slot text, storage_path text)
language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.photo_cases := app_private.lock_unsent_photo_case(p_organization_id, p_link_hash);
  v_file public.photo_case_files;
begin
  select file.* into v_file from public.photo_case_files file
  where file.organization_id = p_organization_id and file.case_id = v_case.id and file.id = p_file_id;
  if not found then
    return query select 'photo_missing'::text, null::uuid, null::text, null::text, null::text;
    return;
  end if;
  return query
    select reservation.verdict, reservation.run_id, v_file.topic, v_file.slot, v_file.storage_path
    from app_private.reserve_organization_ai_run(
      p_organization_id, 'photo-check:' || v_case.id::text || ':' || p_file_id::text, p_reserve_micro_usd
    ) reservation;
end;
$$;
revoke all on function public.start_photo_check(uuid, text, uuid, bigint) from public, anon, authenticated;
grant execute on function public.start_photo_check(uuid, text, uuid, bigint) to service_role;

-- As in 20271222120045_let_a_customer_add_photos_to_a_case.sql, and notes when the first result came. It forgets that
-- with the last photo that has one.
create or replace function app_private.note_photo_case_files(p_organization_id uuid, p_case_id uuid)
returns void language sql security invoker set search_path = '' as $$
  update public.photo_cases photo_case set
    photos_at = case when files.stored > 0 then coalesce(photo_case.photos_at, now()) end,
    checked_at = case when files.checked > 0 then coalesce(photo_case.checked_at, now()) end
  from (
    select count(*) as stored, count(file.readability) as checked from public.photo_case_files file
    where file.organization_id = p_organization_id and file.case_id = p_case_id
  ) files
  where photo_case.organization_id = p_organization_id and photo_case.id = p_case_id;
$$;

-- Keeps the result of a photo's check, also when the case was sent meanwhile, and answers what the customer hears of it:
-- 'lesbar', or the flaw when a better photo is to be asked for, because the case is still open and this motif was not
-- asked for before. Null otherwise, also for a photo that was replaced or removed meanwhile, which keeps nothing.
-- Refusal: photo_link_invalid.
create function public.save_photo_check(
  p_organization_id uuid,
  p_link_hash text,
  p_file_id uuid,
  p_readability text,
  p_manufacturer text,
  p_model text,
  p_built_year integer,
  p_error_code text
)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.photo_cases := app_private.lock_photo_case_by_link(p_link_hash);
  v_motif text;
begin
  if v_case.organization_id is distinct from p_organization_id then raise exception 'photo_link_invalid'; end if;
  update public.photo_case_files file set
    readability = p_readability,
    manufacturer = p_manufacturer,
    model = p_model,
    built_year = p_built_year,
    error_code = p_error_code
  where file.organization_id = p_organization_id and file.case_id = v_case.id and file.id = p_file_id
  returning file.topic || '/' || file.slot into v_motif;
  if v_motif is null then return null; end if;
  perform app_private.note_photo_case_files(p_organization_id, v_case.id);
  if p_readability = 'lesbar' then return p_readability; end if;
  if v_case.received_at is not null or v_motif = any (v_case.asked_again) then return null; end if;
  update public.photo_cases photo_case set asked_again = photo_case.asked_again || v_motif
  where photo_case.organization_id = p_organization_id and photo_case.id = v_case.id;
  return p_readability;
end;
$$;
revoke all on function public.save_photo_check(uuid, text, uuid, text, text, text, integer, text)
  from public, anon, authenticated;
grant execute on function public.save_photo_check(uuid, text, uuid, text, text, text, integer, text) to service_role;
