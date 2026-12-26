-- „Offene Posten“ reads the open items of customers and suppliers from the app (werk-flow/werkflow-planning#1072).
--
-- 1. PostgREST exposes only public, so the two functions the page calls move there as they are: the body, the empty
--    search_path, the security invoker and the grant to service_role alone stay. Each checks the actor itself.
-- 2. open_item_signals: one row per organization, a timestamp that tells an open page to read again, as
--    billing_review_signals does for the billing review. It carries no business meaning. What changes an open item
--    beside an issued invoice is written to ledgers without a client grant, which the realtime doc keeps
--    unpublished: payments, set-offs, a supplier invoice's decisions and values, and expected credits. Admin and
--    Büro read the signal; no client writes it.
-- 3. A trigger on each of these ledgers touches the signal, so no write path can forget it. It is deferred to the
--    end of the transaction: some writers lock a further invoice after the entry, and a signal held until then could
--    make two of them wait for each other. A transaction touches it once, however many entries it writes.
--
-- Expand-only: no released code calls the app_private names, only SQL tests did, and the previous build neither
-- reads nor writes the signal.

alter function app_private.list_open_item_page(uuid, uuid, text, boolean, text, integer, integer, date)
  set schema public;
alter function app_private.get_open_item_figures(uuid, uuid, date) set schema public;

create table public.open_item_signals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations (id) on delete cascade,
  updated_at timestamptz not null default now()
);

alter table public.open_item_signals enable row level security;
create policy open_item_signals_office_select on public.open_item_signals
  for select to authenticated
  using (organization_id in (select app_private.get_user_admin_or_manager_org_ids((select auth.uid()))));
revoke all on table public.open_item_signals from public, anon, authenticated, service_role;
grant select on table public.open_item_signals to authenticated, service_role;
grant insert, update on table public.open_item_signals to service_role;

-- Every version carries its transaction's start time (TRANSACTION_STAMPED_TABLES in lib/realtime/tables.ts).
create trigger open_item_signals_updated_at before update on public.open_item_signals
  for each row execute function public.update_updated_at_column();

create unique index open_item_signals_replident_idx on public.open_item_signals (id, organization_id);
alter table public.open_item_signals replica identity using index open_item_signals_replident_idx;
alter publication supabase_realtime add table public.open_item_signals;
-- An organization's deletion skips the per-row notice (20270111100001).
create trigger emit_realtime_deletion after delete on public.open_item_signals
  for each row
  when (not coalesce(old.organization_id::text = any (pg_catalog.string_to_array(
    pg_catalog.current_setting('app.deleting_organization_ids', true), ',')), false))
  execute function app_private.emit_realtime_deletion();

create function app_private.signal_open_item_change()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.open_item_signals as known (organization_id) values (new.organization_id)
  on conflict (organization_id) do update set updated_at = now() where known.updated_at <> now();
  return null;
end $$;
revoke all on function app_private.signal_open_item_change() from public, anon, authenticated;

create constraint trigger signal_open_item_change after insert on public.invoice_payments
  deferrable initially deferred for each row execute function app_private.signal_open_item_change();
create constraint trigger signal_open_item_change after insert on public.supplier_credit_set_offs
  deferrable initially deferred for each row execute function app_private.signal_open_item_change();
create constraint trigger signal_open_item_change after insert on public.supplier_invoice_events
  deferrable initially deferred for each row execute function app_private.signal_open_item_change();
create constraint trigger signal_open_item_change after insert on public.supplier_expected_credits
  deferrable initially deferred for each row execute function app_private.signal_open_item_change();
create constraint trigger signal_open_item_change after insert on public.supplier_expected_credit_entries
  deferrable initially deferred for each row execute function app_private.signal_open_item_change();
