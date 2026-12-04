-- Textbausteine fill an offer's opening, closing and Position texts
-- (werk-flow/werkflow-planning#741, E2a K11b).
--
-- 1. offer_text_blocks: a Textbaustein, a named text for an offer's opening
--    („einleitung“), its closing („schluss“) or a Position's description
--    („position“), kept by Admin and Büro under „Angebote“ → „Textbausteine“.
--    Inserting copies the text, so a later change leaves every offer as it is;
--    no offer references a Textbaustein. Archived and restored, never deleted.
-- 2. save_offer_text_block: creates one, or changes one at the version the
--    form was filled from, with a retry key that stays the creation's own.
-- 3. list_offer_text_block_page and search_offer_text_block_options: the list
--    and the editor's pickers.
--
-- A manager's session reads the rows only to hear of another session's change
-- (Realtime, as offers); a field worker reads no row. The server reads and
-- writes them with the service role after the manager check (lib/price-catalog/).
--
-- Expand-only: one new table and three new functions.
--
-- Prevention: Tier 1 (the checks, RLS, the policy and the grants), Tier 2
-- supabase/tests/offer_text_blocks.sql.

create table public.offer_text_blocks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null,
  name text not null,
  body text not null,
  -- 1, 2, 3 … per save; a save names the one its form was filled from.
  version integer not null default 1,
  -- The key of the save that created it, and of the latest save: a repeat of either answers it.
  create_attempt_key uuid not null,
  attempt_key uuid not null,
  archived_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint offer_text_blocks_id_organization_key unique (id, organization_id),
  constraint offer_text_blocks_create_attempt_key unique (organization_id, create_attempt_key),
  constraint offer_text_blocks_attempt_key unique (organization_id, attempt_key),
  constraint offer_text_blocks_kind_check check (kind in ('einleitung', 'schluss', 'position')),
  constraint offer_text_blocks_name_check check (length(btrim(name)) between 1 and 200),
  -- An offer's opening and closing texts and a Position's description each hold up to 4000 characters.
  constraint offer_text_blocks_body_check check (length(btrim(body)) between 1 and 4000),
  constraint offer_text_blocks_version_check check (version >= 1)
);

create index offer_text_blocks_organization_kind_name_idx
  on public.offer_text_blocks (organization_id, kind, lower(name), id);
create index offer_text_blocks_organization_name_idx on public.offer_text_blocks (organization_id, lower(name), id);
create index offer_text_blocks_created_by_idx on public.offer_text_blocks (created_by);
create index offer_text_blocks_updated_by_idx on public.offer_text_blocks (updated_by);

create trigger offer_text_blocks_set_updated_at
before update on public.offer_text_blocks
for each row execute function public.set_updated_at();

-- A Textbaustein outlives every direct DELETE; only the cascade of a deleted organization removes it.
create function app_private.keep_offer_text_blocks()
returns trigger language plpgsql set search_path = '' as $$
begin
  if pg_trigger_depth() > 1 then return old; end if;
  raise exception 'offer_text_block_is_archived_not_deleted';
end;
$$;
revoke all on function app_private.keep_offer_text_blocks() from public, anon, authenticated;

create trigger offer_text_blocks_keep
before delete on public.offer_text_blocks
for each row execute function app_private.keep_offer_text_blocks();

-- A manager's session reads the rows only to hear of a change; the server reads and writes them.
alter table public.offer_text_blocks enable row level security;
create policy "Managers can view offer text blocks in their orgs" on public.offer_text_blocks
  for select to authenticated
  using (organization_id in (select app_private.get_user_admin_or_manager_org_ids((select auth.uid()))));
revoke all on table public.offer_text_blocks from public, anon, authenticated, service_role;
-- Only what a change notice names: the text, its authors and its retry keys stay with the server.
grant select (id, organization_id, updated_at) on table public.offer_text_blocks to authenticated;
grant select, insert, update on table public.offer_text_blocks to service_role;

alter table public.offer_text_blocks replica identity using index offer_text_blocks_id_organization_key;
alter publication supabase_realtime add table public.offer_text_blocks;
create trigger emit_realtime_deletion after delete on public.offer_text_blocks
  for each row
  when (not coalesce(old.organization_id::text = any (pg_catalog.string_to_array(
    pg_catalog.current_setting('app.deleting_organization_ids', true), ',')), false))
  execute function app_private.emit_realtime_deletion();

-- 2. A new Textbaustein (p_text_block_id null, p_expected_version 0), or the
-- next version of one of the organization at the version the form was filled
-- from: another session's save meanwhile refuses this one. An archived one
-- takes a change and stays archived. A repeat under the creating or the
-- latest save's key answers that save. The caller resolved the organization,
-- the actor and every value.
-- Refusals: invalid_input, not_authorized, text_block_not_found, text_block_changed.
create function public.save_offer_text_block(
  p_actor_id uuid,
  p_organization_id uuid,
  p_text_block_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_kind text,
  p_name text,
  p_body text
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_block public.offer_text_blocks;
begin
  if p_actor_id is null or p_organization_id is null or p_attempt_key is null
    or p_expected_version is null or p_expected_version < 0
    or (p_text_block_id is null) is distinct from (p_expected_version = 0)
    or coalesce(p_kind, '') not in ('einleitung', 'schluss', 'position')
    or length(btrim(coalesce(p_name, ''))) not between 1 and 200
    or length(btrim(coalesce(p_body, ''))) not between 1 and 4000
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  -- Two first saves under one key wait for each other, so the second answers the first.
  perform pg_advisory_xact_lock(hashtextextended(p_organization_id::text || ':offer-text-block:' || p_attempt_key::text, 0));
  -- A creation's key stays its own after later saves, so its repeat never creates a second one.
  select * into v_block from public.offer_text_blocks block
  where block.organization_id = p_organization_id
    and (block.attempt_key = p_attempt_key or block.create_attempt_key = p_attempt_key)
  limit 1;
  if found then
    if p_text_block_id is not null and v_block.id <> p_text_block_id then raise exception 'invalid_input'; end if;
    return jsonb_build_object('textBlockId', v_block.id, 'version', v_block.version, 'updatedAt', v_block.updated_at);
  end if;

  if p_text_block_id is null then
    insert into public.offer_text_blocks (
      organization_id, kind, name, body, create_attempt_key, attempt_key, created_by, updated_by
    ) values (
      p_organization_id, p_kind, btrim(p_name), btrim(p_body), p_attempt_key, p_attempt_key, p_actor_id, p_actor_id
    ) returning * into v_block;
    return jsonb_build_object('textBlockId', v_block.id, 'version', v_block.version, 'updatedAt', v_block.updated_at);
  end if;

  select * into v_block from public.offer_text_blocks block
  where block.organization_id = p_organization_id and block.id = p_text_block_id
  for no key update;
  if not found then raise exception 'text_block_not_found'; end if;
  if v_block.version <> p_expected_version then raise exception 'text_block_changed'; end if;
  update public.offer_text_blocks block set
    kind = p_kind, name = btrim(p_name), body = btrim(p_body), version = block.version + 1,
    attempt_key = p_attempt_key, updated_by = p_actor_id
  where block.organization_id = p_organization_id and block.id = p_text_block_id
  returning * into v_block;
  return jsonb_build_object('textBlockId', v_block.id, 'version', v_block.version, 'updatedAt', v_block.updated_at);
end;
$$;
revoke all on function public.save_offer_text_block(uuid, uuid, uuid, integer, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.save_offer_text_block(uuid, uuid, uuid, integer, uuid, text, text, text)
  to service_role;

-- 3. One page of the organization's active or archived Textbausteine, of one
-- kind or all, by name.
create function public.list_offer_text_block_page(
  p_organization_id uuid,
  p_view text default 'aktiv',
  p_kind text default null,
  p_search text default '',
  p_page integer default 1,
  p_page_size integer default 50
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with matching as materialized (
    select block.id, block.name
    from public.offer_text_blocks block
    where block.organization_id = p_organization_id
      and case when coalesce(p_view, 'aktiv') = 'archiviert' then block.archived_at is not null
        else block.archived_at is null end
      and (p_kind is null or block.kind = p_kind)
      and (coalesce(p_search, '') = ''
        or strpos(lower(concat_ws(' ', block.name, block.body)), lower(p_search)) > 0)
  ), page as (
    select * from matching order by lower(name), id
    limit least(greatest(p_page_size, 1), 100)
    offset (greatest(p_page, 1)::bigint - 1) * least(greatest(p_page_size, 1), 100)
  ) select jsonb_build_object(
    'total', (select count(*) from matching),
    'hasAny', exists (select 1 from public.offer_text_blocks block where block.organization_id = p_organization_id),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', block.id,
        'kind', block.kind,
        'name', block.name,
        'body', block.body,
        'version', block.version,
        'archived', block.archived_at is not null
      ) order by lower(block.name), block.id)
      from page
      join public.offer_text_blocks block on block.id = page.id and block.organization_id = p_organization_id
    ), '[]')
  );
$$;
revoke all on function public.list_offer_text_block_page(uuid, text, text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.list_offer_text_block_page(uuid, text, text, text, integer, integer)
  to service_role;

-- The pickers: active Textbausteine of one kind by name, 50 per page, each
-- with its text, which the editor copies.
create function public.search_offer_text_block_options(
  p_organization_id uuid,
  p_kind text,
  p_search text default '',
  p_offset integer default 0
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with page as (
    select block.id, block.name, block.body
    from public.offer_text_blocks block
    where block.organization_id = p_organization_id
      and block.kind = p_kind
      and block.archived_at is null
      and (coalesce(p_search, '') = ''
        or strpos(lower(concat_ws(' ', block.name, block.body)), lower(p_search)) > 0)
    order by lower(block.name), block.id
    limit 51 offset greatest(coalesce(p_offset, 0), 0)
  ), choices as (
    select * from page order by lower(name), id limit 50
  ) select jsonb_build_object(
    'options', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'body', body)
      order by lower(name), id) from choices), '[]'),
    'hasMore', (select count(*) > 50 from page)
  );
$$;
revoke all on function public.search_offer_text_block_options(uuid, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.search_offer_text_block_options(uuid, text, text, integer) to service_role;
