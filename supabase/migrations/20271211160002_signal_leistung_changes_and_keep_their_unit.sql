-- A Leistung's rename, archive and new price reach open pages, and its unit
-- never changes (werk-flow/werkflow-planning#607).
--
-- 1. leistung_signals: one row per Leistung, a timestamp that tells an open
--    Leistungen page and an open customer page whose conditions name the
--    Leistung to read again, as billing_review_signals does for the billing
--    review. It carries no business meaning, so the Leistungen tables stay
--    unpublished and no reader of a Leistung starts listening to it. Admin and
--    Büro read it; no client writes it. An organization's deletion skips the
--    per-row notice.
-- 2. Every write of a Leistung and every new price version touches its signal
--    in the same statement, through a trigger, so no write path can forget it.
--    The signal's stamp is the writing transaction's start time, as the
--    Leistung's own updated_at, so the saving tab knows its own echo.
-- 3. A Leistung's unit never changes. Its dated prices, a customer's own
--    prices and a Leistungspaket's quantities count in that unit and keep
--    none of their own, and every Leistung has a price from its creation on,
--    so a changed unit would turn a price per hour into a price per piece.
--    An offer Position and an invoice line keep their own unit and are not
--    the reason.
--
-- Expand-only: one new table, two new functions and three triggers on
-- existing tables. One write of the previous build is refused on purpose:
-- its edit form still offers a unit, and saving a changed unit there, during
-- the deploy or after an Instant Rollback, fails as a whole like any refused
-- save. Every edit that keeps the unit saves.
--
-- Prevention: Tier 1 (the triggers, RLS, the policy and the grants), Tier 2
-- supabase/tests/leistung_prices.sql and `bun run realtime:check`.

-- 1. The signal of a Leistung, keyed by the Leistung's id.
create table public.leistung_signals (
  id uuid primary key,
  organization_id uuid not null,
  updated_at timestamptz not null default now(),
  -- A Leistung is archived, never deleted: only an organization's deletion removes both.
  constraint leistung_signals_leistung_fk foreign key (id, organization_id)
    references public.leistungen (id, organization_id) on delete cascade
);

create index leistung_signals_organization_idx on public.leistung_signals (organization_id);

alter table public.leistung_signals enable row level security;
create policy "Managers can view leistung signals in their orgs" on public.leistung_signals
  for select to authenticated
  using (organization_id in (select app_private.get_user_admin_or_manager_org_ids((select auth.uid()))));
revoke all on table public.leistung_signals from public, anon, authenticated, service_role;
grant select on table public.leistung_signals to authenticated, service_role;
grant insert, update on table public.leistung_signals to service_role;

-- Every version carries its transaction's start time (TRANSACTION_STAMPED_TABLES in lib/realtime/tables.ts).
create trigger leistung_signals_set_updated_at
before update on public.leistung_signals
for each row execute function public.set_updated_at();

create unique index leistung_signals_replident_idx on public.leistung_signals (id, organization_id);
alter table public.leistung_signals replica identity using index leistung_signals_replident_idx;
alter publication supabase_realtime add table public.leistung_signals;
-- An organization's deletion skips the per-row notice (20270111100001).
create trigger emit_realtime_deletion after delete on public.leistung_signals
  for each row
  when (not coalesce(old.organization_id::text = any (pg_catalog.string_to_array(
    pg_catalog.current_setting('app.deleting_organization_ids', true), ',')), false))
  execute function app_private.emit_realtime_deletion();

-- 2. Touches the signal of the Leistung a new or changed row of leistungen or
-- leistung_price_versions names. Runs as the writer, the service role.
create function app_private.signal_leistung_change()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_leistung_id uuid;
begin
  -- A record field resolves only on the row type that has it, so each table takes its own branch.
  if tg_table_name = 'leistungen' then
    v_leistung_id := new.id;
  else
    v_leistung_id := new.leistung_id;
  end if;
  insert into public.leistung_signals (id, organization_id) values (v_leistung_id, new.organization_id)
  on conflict (id) do update set updated_at = now();
  return null;
end;
$$;
revoke all on function app_private.signal_leistung_change() from public, anon, authenticated;

create trigger leistungen_signal_change
after insert or update on public.leistungen
for each row execute function app_private.signal_leistung_change();
create trigger leistung_price_versions_signal_change
after insert on public.leistung_price_versions
for each row execute function app_private.signal_leistung_change();

-- 3. Refuses every write that changes a Leistung's unit, the service role's included.
create function app_private.keep_leistung_unit()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'leistung_unit_is_fixed';
end;
$$;
revoke all on function app_private.keep_leistung_unit() from public, anon, authenticated;

-- @destructive: after release d05d195e5: that build's Leistung form still offers a unit change, and refusing it is the intended refusal; every edit that keeps the unit saves
create trigger leistungen_keep_unit
before update of unit on public.leistungen
for each row when (new.unit is distinct from old.unit)
execute function app_private.keep_leistung_unit();
