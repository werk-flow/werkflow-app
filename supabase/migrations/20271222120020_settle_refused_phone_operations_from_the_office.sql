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
--
-- Prevention: Tier 2, supabase/tests/field_sync_refusals.sql (who settles, who
-- executes, who receives), supabase/tests/realtime_deletions.sql and
-- `bun run realtime:check` (the publication and the deletion trigger).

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
