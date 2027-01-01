-- Textbausteine: Admin and Büro keep them at a version with a retry key, an
-- archived one is never deleted, and no client role and no other organization
-- reads one (migration 20271105140000_keep_textbausteine_for_offers.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('38880000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'text-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('38880000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'text-buero@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('38880000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'text-employee@example.test', '', now(), '{}',
 '{"first_name":"Lena","last_name":"Monteurin"}', now(), now()),
('38880000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'text-outsider@example.test', '', now(), '{}',
 '{"first_name":"Otto","last_name":"Fremd"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('38880000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH', '38880000-0000-4000-8000-000000000001', 'TXBSQL'),
('38880000-0000-4000-8000-000000000011', 'Fremde Haustechnik GmbH', '38880000-0000-4000-8000-000000000004', 'TXBSQO');
insert into public.organization_members (organization_id, user_id, role) values
('38880000-0000-4000-8000-000000000010', '38880000-0000-4000-8000-000000000002', 'buero'),
('38880000-0000-4000-8000-000000000010', '38880000-0000-4000-8000-000000000003', 'employee');

create function pg_temp.expect_refusal(p_label text, p_statement text, p_refusal text) returns void
language plpgsql as $$
begin
  begin
    execute p_statement;
  exception when others then
    if sqlerrm is distinct from p_refusal and sqlstate is distinct from p_refusal then
      raise exception '% refused with % (%) instead of %', p_label, sqlerrm, sqlstate, p_refusal;
    end if;
    return;
  end;
  raise exception '% was not refused', p_label;
end;
$$;
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role, authenticated;

-- Grants: no client role writes a Textbaustein or runs its functions, anon reads none, and the server never
-- deletes one. A signed-in session reads only through the managers' policy below.
do $$
declare
  v_role text;
begin
  if has_table_privilege('anon', 'public.offer_text_blocks', 'SELECT') then
    raise exception 'anon can read offer_text_blocks';
  end if;
  -- A change notice names the row and its stamp; the text, authors and retry keys stay with the server.
  if not has_column_privilege('authenticated', 'public.offer_text_blocks', 'updated_at', 'SELECT')
    or has_table_privilege('authenticated', 'public.offer_text_blocks', 'SELECT')
    or has_column_privilege('authenticated', 'public.offer_text_blocks', 'body', 'SELECT')
    or has_column_privilege('authenticated', 'public.offer_text_blocks', 'name', 'SELECT')
    or has_column_privilege('authenticated', 'public.offer_text_blocks', 'attempt_key', 'SELECT')
    or has_column_privilege('authenticated', 'public.offer_text_blocks', 'created_by', 'SELECT') then
    raise exception 'a signed-in session reads more of a Textbaustein than its change notice';
  end if;
  foreach v_role in array array['anon', 'authenticated'] loop
    if has_table_privilege(v_role, 'public.offer_text_blocks', 'INSERT')
      or has_table_privilege(v_role, 'public.offer_text_blocks', 'UPDATE')
      or has_table_privilege(v_role, 'public.offer_text_blocks', 'DELETE') then
      raise exception '% holds a privilege on offer_text_blocks', v_role;
    end if;
    if has_function_privilege(v_role, 'public.save_offer_text_block(uuid,uuid,uuid,integer,uuid,text,text,text)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.list_offer_text_block_page(uuid,text,text,text,integer,integer)', 'EXECUTE')
      or has_function_privilege(v_role, 'public.search_offer_text_block_options(uuid,text,text,integer)', 'EXECUTE') then
      raise exception '% can execute a Textbaustein function', v_role;
    end if;
  end loop;
  if has_table_privilege('service_role', 'public.offer_text_blocks', 'DELETE') then
    raise exception 'service_role can delete a Textbaustein';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.offer_text_blocks'::regclass) then
    raise exception 'offer_text_blocks runs without RLS';
  end if;
end;
$$;

set local role service_role;
create function pg_temp.save(p_actor uuid, p_block uuid, p_expected integer, p_key uuid, p_body text)
returns jsonb language sql as $$
  select public.save_offer_text_block(p_actor, '38880000-0000-4000-8000-000000000010', p_block, p_expected, p_key,
    'einleitung', 'Einleitung Wartung', p_body);
$$;

-- Büro creates one, a repeat under the same key answers it, and a change at its version is version 2.
do $$
declare
  v_first jsonb;
  v_second jsonb;
begin
  v_first := pg_temp.save('38880000-0000-4000-8000-000000000002', null, 0, '38880000-0000-4000-8000-000000000101',
    'Vielen Dank für Ihre Anfrage.');
  if pg_temp.save('38880000-0000-4000-8000-000000000002', null, 0, '38880000-0000-4000-8000-000000000101',
      'Vielen Dank für Ihre Anfrage.') is distinct from v_first or v_first ->> 'version' is distinct from '1' then
    raise exception 'a repeated first save answered otherwise than %', v_first;
  end if;
  if (select count(*) from public.offer_text_blocks block
      where block.organization_id = '38880000-0000-4000-8000-000000000010') <> 1 then
    raise exception 'a repeated first save created a second Textbaustein';
  end if;
  v_second := pg_temp.save('38880000-0000-4000-8000-000000000002', (v_first ->> 'textBlockId')::uuid, 1,
    '38880000-0000-4000-8000-000000000102', '  Vielen Dank für Ihre Anfrage, wir bieten an:  ');
  if v_second ->> 'version' is distinct from '2'
    or (select block.body from public.offer_text_blocks block
      where block.organization_id = '38880000-0000-4000-8000-000000000010')
      is distinct from 'Vielen Dank für Ihre Anfrage, wir bieten an:' then
    raise exception 'the change was not saved trimmed as version 2: %', v_second;
  end if;
  -- A repeat of the change after a lost answer answers it, not a refusal for the version it made.
  if pg_temp.save('38880000-0000-4000-8000-000000000002', (v_first ->> 'textBlockId')::uuid, 1,
      '38880000-0000-4000-8000-000000000102', 'Vielen Dank für Ihre Anfrage, wir bieten an:') is distinct from v_second then
    raise exception 'a repeated change was refused or saved again';
  end if;
  -- The creator's repeat after another session's change answers the same Textbaustein, never a second one.
  if pg_temp.save('38880000-0000-4000-8000-000000000002', null, 0, '38880000-0000-4000-8000-000000000101',
      'Vielen Dank für Ihre Anfrage.') ->> 'textBlockId' is distinct from v_first ->> 'textBlockId'
    or (select count(*) from public.offer_text_blocks block
      where block.organization_id = '38880000-0000-4000-8000-000000000010') <> 1 then
    raise exception 'a creation repeated after a change created a second Textbaustein';
  end if;
end;
$$;

create temp table ids on commit drop as
select block.id as block from public.offer_text_blocks block
where block.organization_id = '38880000-0000-4000-8000-000000000010';
grant select on ids to service_role;

-- A stale form, a foreign organization, an employee and bad values are refused.
select pg_temp.expect_refusal('a change against an older version',
  format($sql$select pg_temp.save('38880000-0000-4000-8000-000000000002', %L, 1, gen_random_uuid(), 'Alt')$sql$,
    (select block from ids)), 'text_block_changed');
select pg_temp.expect_refusal('a Textbaustein of this organization changed for another',
  format($sql$select public.save_offer_text_block('38880000-0000-4000-8000-000000000004',
    '38880000-0000-4000-8000-000000000011', %L, 2, gen_random_uuid(), 'schluss', 'Fremd', 'Fremd')$sql$,
    (select block from ids)), 'text_block_not_found');
select pg_temp.expect_refusal('an employee''s save',
  $sql$select pg_temp.save('38880000-0000-4000-8000-000000000003', null, 0, gen_random_uuid(), 'Text')$sql$,
  'not_authorized');
select pg_temp.expect_refusal('an empty text',
  $sql$select pg_temp.save('38880000-0000-4000-8000-000000000002', null, 0, gen_random_uuid(), '  ')$sql$,
  'invalid_input');
select pg_temp.expect_refusal('a text over 4000 characters',
  $sql$select pg_temp.save('38880000-0000-4000-8000-000000000002', null, 0, gen_random_uuid(), repeat('x', 4001))$sql$,
  'invalid_input');
select pg_temp.expect_refusal('an unknown kind',
  $sql$select public.save_offer_text_block('38880000-0000-4000-8000-000000000002', '38880000-0000-4000-8000-000000000010',
    null, 0, gen_random_uuid(), 'gruss', 'Gruß', 'Text')$sql$, 'invalid_input');

-- The list and the picker read the organization's own, of the asked kind; another organization reads nothing.
do $$
begin
  if public.list_offer_text_block_page('38880000-0000-4000-8000-000000000010', 'aktiv', 'einleitung', 'bieten')
      #>> '{rows,0,version}' is distinct from '2'
    or public.list_offer_text_block_page('38880000-0000-4000-8000-000000000010', 'aktiv', 'schluss') ->> 'total'
      is distinct from '0'
    or public.search_offer_text_block_options('38880000-0000-4000-8000-000000000010', 'einleitung')
      #>> '{options,0,body}' is distinct from 'Vielen Dank für Ihre Anfrage, wir bieten an:'
    or public.search_offer_text_block_options('38880000-0000-4000-8000-000000000010', 'position') -> 'options'
      is distinct from '[]'::jsonb then
    raise exception 'the list or the picker read the Textbausteine wrongly';
  end if;
  if public.list_offer_text_block_page('38880000-0000-4000-8000-000000000011') ->> 'total' is distinct from '0'
    or public.search_offer_text_block_options('38880000-0000-4000-8000-000000000011', 'einleitung') -> 'options'
      is distinct from '[]'::jsonb then
    raise exception 'another organization read the Textbaustein';
  end if;
end;
$$;

-- The picker finds a Textbaustein of either kind by its name or its text and answers what the editor copies.
savepoint picker_search;
select public.save_offer_text_block('38880000-0000-4000-8000-000000000002', '38880000-0000-4000-8000-000000000010',
  null, 0, gen_random_uuid(), 'position', 'Wartung Gastherme', 'Brenner reinigen.');
do $$
declare
  v_case record;
  v_options jsonb;
begin
  for v_case in select * from (values
    ('einleitung', 'einleitung wartung', 'Einleitung Wartung', 'Vielen Dank für Ihre Anfrage, wir bieten an:'),
    ('einleitung', 'bieten', 'Einleitung Wartung', 'Vielen Dank für Ihre Anfrage, wir bieten an:'),
    ('position', 'gastherme', 'Wartung Gastherme', 'Brenner reinigen.'),
    ('position', 'brenner', 'Wartung Gastherme', 'Brenner reinigen.'),
    ('position', 'einleitung', null, null)
  ) as searched (kind, search, name, body) loop
    v_options := public.search_offer_text_block_options('38880000-0000-4000-8000-000000000010',
      v_case.kind, v_case.search) -> 'options';
    if v_options is distinct from coalesce((select jsonb_agg(jsonb_build_object('id', block.id, 'name', v_case.name,
          'body', v_case.body)) from public.offer_text_blocks block
        where block.organization_id = '38880000-0000-4000-8000-000000000010' and block.name = v_case.name),
        '[]'::jsonb) then
      raise exception 'the % picker answered „%“ with %', v_case.kind, v_case.search, v_options;
    end if;
  end loop;
end;
$$;
rollback to savepoint picker_search;

-- An archived one leaves the picker, takes a change and stays archived; it is never deleted.
update public.offer_text_blocks set archived_at = now()
where id = (select block from ids) and organization_id = '38880000-0000-4000-8000-000000000010';
do $$
begin
  if public.search_offer_text_block_options('38880000-0000-4000-8000-000000000010', 'einleitung') -> 'options'
      is distinct from '[]'::jsonb then
    raise exception 'an archived Textbaustein stays in the picker';
  end if;
end;
$$;
select pg_temp.save('38880000-0000-4000-8000-000000000002', (select block from ids), 2, gen_random_uuid(), 'Neu');
do $$
begin
  if coalesce((select block.archived_at is null or block.version <> 3 from public.offer_text_blocks block
      where block.id = (select block from ids) and block.organization_id = '38880000-0000-4000-8000-000000000010'), true) then
    raise exception 'a change of an archived Textbaustein was refused or restored it';
  end if;
end;
$$;
select pg_temp.expect_refusal('a delete through the grants',
  format($sql$delete from public.offer_text_blocks where id = %L
    and organization_id = '38880000-0000-4000-8000-000000000010'$sql$, (select block from ids)), '42501');
reset role;
select pg_temp.expect_refusal('a delete past the grants',
  format($sql$delete from public.offer_text_blocks where id = %L
    and organization_id = '38880000-0000-4000-8000-000000000010'$sql$, (select block from ids)),
  'offer_text_block_is_archived_not_deleted');

-- A manager's session reads its organization's rows, to hear of a change; a field worker and another
-- organization's admin read none.
create function pg_temp.rows_read_by(p_user uuid) returns bigint language plpgsql as $$
declare
  v_count bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into v_count from public.offer_text_blocks;
  execute 'reset role';
  return v_count;
end;
$$;
do $$
begin
  if pg_temp.rows_read_by('38880000-0000-4000-8000-000000000001') is distinct from 1
    or pg_temp.rows_read_by('38880000-0000-4000-8000-000000000002') is distinct from 1 then
    raise exception 'Admin or Büro does not read its organization''s Textbaustein';
  end if;
  if pg_temp.rows_read_by('38880000-0000-4000-8000-000000000003') is distinct from 0
    or pg_temp.rows_read_by('38880000-0000-4000-8000-000000000004') is distinct from 0 then
    raise exception 'a field worker or another organization read a Textbaustein';
  end if;
end;
$$;

-- Deleting an organization removes its Textbausteine (legitimate teardown).
reset role;
delete from public.organizations where id = '38880000-0000-4000-8000-000000000010';
do $$
begin
  if exists (select 1 from public.offer_text_blocks where organization_id = '38880000-0000-4000-8000-000000000010') then
    raise exception 'organization cascade left Textbausteine';
  end if;
end;
$$;

rollback;
