-- Saving a step's details covers only the values the dialog opened with: when somebody
-- changed one since, the save is refused and writes nothing, and a step nobody changed is
-- never refused (migration 20271222120154_save_the_shown_step_details.sql,
-- werk-flow/werkflow-planning#1538).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('15380000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'step-details-admin@example.test', '', now(), '{}',
 '{"first_name":"Admin","last_name":"Schritte"}', now(), now()),
('15380000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'step-details-employee@example.test', '', now(), '{}',
 '{"first_name":"Employee","last_name":"Schritte"}', now(), now()),
('15380000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'step-details-foreign@example.test', '', now(), '{}',
 '{"first_name":"Foreign","last_name":"Schritte"}', now(), now()),
('15380000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'step-details-suspended@example.test', '', now(), '{}',
 '{"first_name":"Suspended","last_name":"Schritte"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('15380000-0000-4000-8000-000000000010', 'Step details SQL',
 '15380000-0000-4000-8000-000000000001', 'STEPDET'),
('15380000-0000-4000-8000-000000000011', 'Step details SQL foreign',
 '15380000-0000-4000-8000-000000000003', 'STEPDETF');
insert into public.organization_members (organization_id, user_id, role) values
('15380000-0000-4000-8000-000000000010', '15380000-0000-4000-8000-000000000002', 'employee'),
('15380000-0000-4000-8000-000000000010', '15380000-0000-4000-8000-000000000004', 'buero');
insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
select record.organization_id, record.id, 'suspended', now() from public.employee_records record
where record.organization_id = '15380000-0000-4000-8000-000000000010'
  and record.user_id = '15380000-0000-4000-8000-000000000004';

insert into public.jobs (id, organization_id, job_number, title, created_by) values
('15380000-0000-4000-8000-000000000020', '15380000-0000-4000-8000-000000000010',
 'STEP-1', 'Wartung', '15380000-0000-4000-8000-000000000001'),
('15380000-0000-4000-8000-000000000021', '15380000-0000-4000-8000-000000000011',
 'STEP-9', 'Fremder Auftrag', '15380000-0000-4000-8000-000000000003');
insert into public.job_instruction_items
  (id, organization_id, job_id, content, sort_order, group_label, notes, created_by) values
('15380000-0000-4000-8000-000000000030', '15380000-0000-4000-8000-000000000010',
 '15380000-0000-4000-8000-000000000020', 'Ventil prüfen', 0, 'Bad', 'Langsam öffnen',
 '15380000-0000-4000-8000-000000000001'),
('15380000-0000-4000-8000-000000000031', '15380000-0000-4000-8000-000000000010',
 '15380000-0000-4000-8000-000000000020', 'Leitung entleeren', 1, null, null,
 '15380000-0000-4000-8000-000000000001'),
('15380000-0000-4000-8000-000000000032', '15380000-0000-4000-8000-000000000010',
 '15380000-0000-4000-8000-000000000020', 'Strom abschalten', 2, null, null,
 '15380000-0000-4000-8000-000000000001'),
('15380000-0000-4000-8000-000000000033', '15380000-0000-4000-8000-000000000010',
 '15380000-0000-4000-8000-000000000020', 'Druck prüfen', 3, null, null,
 '15380000-0000-4000-8000-000000000001'),
('15380000-0000-4000-8000-000000000039', '15380000-0000-4000-8000-000000000011',
 '15380000-0000-4000-8000-000000000021', 'Fremder Schritt', 0, null, null,
 '15380000-0000-4000-8000-000000000003');
-- The dialog numbers requirements 0 and 1; the database holds other numbers in the same order.
insert into public.job_instruction_item_evidence_requirements
  (id, organization_id, instruction_item_id, description, document_category, sort_order) values
('15380000-0000-4000-8000-000000000041', '15380000-0000-4000-8000-000000000010',
 '15380000-0000-4000-8000-000000000030', 'Foto vom Ventil', 'photo', 3),
('15380000-0000-4000-8000-000000000040', '15380000-0000-4000-8000-000000000010',
 '15380000-0000-4000-8000-000000000030', 'Bericht', 'report', 7);
insert into public.job_instruction_item_dependencies
  (organization_id, predecessor_item_id, dependent_item_id) values
('15380000-0000-4000-8000-000000000010', '15380000-0000-4000-8000-000000000032',
 '15380000-0000-4000-8000-000000000030'),
('15380000-0000-4000-8000-000000000010', '15380000-0000-4000-8000-000000000031',
 '15380000-0000-4000-8000-000000000030');

insert into public.documents (
  id, organization_id, storage_path, original_file_name, display_name, category, size_bytes, uploaded_by
) values
('15380000-0000-4000-8000-000000000050', '15380000-0000-4000-8000-000000000010',
 '15380000-0000-4000-8000-000000000010/ventil.jpg', 'Ventil.jpg', 'Ventil.jpg', 'photo', 10,
 '15380000-0000-4000-8000-000000000001');
insert into public.document_links (organization_id, document_id, job_id, created_by) values
('15380000-0000-4000-8000-000000000010', '15380000-0000-4000-8000-000000000050',
 '15380000-0000-4000-8000-000000000020', '15380000-0000-4000-8000-000000000001');

-- What the dialog of the step shows, the predecessors in the order of their labels.
create function pg_temp.opened() returns jsonb language sql as $$
  select '{"item_kind": "checklist", "requirement_state": "required", "group_label": "Bad", "notes": "Langsam öffnen",
    "evidence": [
      {"id": "15380000-0000-4000-8000-000000000041", "description": "Foto vom Ventil", "document_category": "photo"},
      {"id": "15380000-0000-4000-8000-000000000040", "description": "Bericht", "document_category": "report"}],
    "predecessor_item_ids": ["15380000-0000-4000-8000-000000000032", "15380000-0000-4000-8000-000000000031"]}'::jsonb
$$;

-- Saves the opened values with p_changes over them, numbering the requirements as the dialog does.
create function pg_temp.save(
  p_changes jsonb,
  p_shown jsonb default pg_temp.opened(),
  p_actor uuid default '15380000-0000-4000-8000-000000000001',
  p_item uuid default '15380000-0000-4000-8000-000000000030'
) returns void language sql as $$
  select public.update_shown_instruction_item_details(
    '15380000-0000-4000-8000-000000000010', p_item, p_actor, p_shown,
    v.new ->> 'item_kind', v.new ->> 'requirement_state', v.new ->> 'group_label', v.new ->> 'notes',
    (select coalesce(jsonb_agg(entry || jsonb_build_object('sort_order', place - 1)), '[]')
      from jsonb_array_elements(v.new -> 'evidence') with ordinality evidence(entry, place)),
    array(select id::uuid from jsonb_array_elements_text(v.new -> 'predecessor_item_ids') id)
  ) from (select pg_temp.opened() || p_changes as new) v
$$;

-- Every row a save could write for the organization's steps, with its place: an update moves it.
create function pg_temp.stored() returns jsonb language sql as $$
  select jsonb_build_object(
    'items', (select jsonb_agg(jsonb_build_array(item.ctid, to_jsonb(item)) order by item.id)
      from public.job_instruction_items item
      where item.organization_id = '15380000-0000-4000-8000-000000000010'),
    'evidence', (select jsonb_agg(jsonb_build_array(requirement.ctid, to_jsonb(requirement)) order by requirement.id)
      from public.job_instruction_item_evidence_requirements requirement
      where requirement.organization_id = '15380000-0000-4000-8000-000000000010'),
    'dependencies', (select jsonb_agg(jsonb_build_array(dependency.ctid, to_jsonb(dependency)) order by dependency.id)
      from public.job_instruction_item_dependencies dependency
      where dependency.organization_id = '15380000-0000-4000-8000-000000000010'))
$$;

-- Runs the statement and requires the refusal and unchanged rows.
create function pg_temp.expect_refusal(p_label text, p_statement text, p_refusal text) returns void
language plpgsql as $$
declare
  v_before jsonb := pg_temp.stored();
  v_refusal text;
begin
  begin
    execute p_statement;
  exception when others then
    v_refusal := sqlerrm;
  end;
  if v_refusal is distinct from p_refusal then
    raise exception '% answered % instead of %', p_label, coalesce(v_refusal, 'success'), p_refusal;
  end if;
  if pg_temp.stored() is distinct from v_before then raise exception '% changed a row', p_label; end if;
end;
$$;

-- Somebody makes the change while the dialog is open; its save of a new note is refused.
-- The change is undone afterwards, so each case starts from the opened values.
create function pg_temp.expect_stale_after(p_label text, p_change text) returns void
language plpgsql as $$
begin
  begin
    execute p_change;
    perform pg_temp.expect_refusal(p_label, $save$select pg_temp.save('{"notes": "Neu"}')$save$,
      'instruction_item_details_stale');
    raise exception using errcode = 'WF001';
  exception when sqlstate 'WF001' then null;
  end;
end;
$$;

grant execute on all functions in schema pg_temp to service_role;
set local role service_role;

-- The actor and the organization come before any answer about the values.
select pg_temp.expect_refusal('a field worker''s save over other values',
  $$select pg_temp.save('{"notes": "Neu"}', '{}', '15380000-0000-4000-8000-000000000002')$$,
  'not_authorized');
select pg_temp.expect_refusal('a save by a suspended Büro member',
  $$select pg_temp.save('{"notes": "Neu"}', p_actor => '15380000-0000-4000-8000-000000000004')$$,
  'not_authorized');
select pg_temp.expect_refusal('a save by the other organization''s admin',
  $$select pg_temp.save('{"notes": "Neu"}', '{}', '15380000-0000-4000-8000-000000000003')$$,
  'not_authorized');
select pg_temp.expect_refusal('a save of the other organization''s step',
  $$select pg_temp.save('{"notes": "Neu"}', '{}', p_item => '15380000-0000-4000-8000-000000000039')$$,
  'item_not_found');
select pg_temp.expect_refusal('a save without the opened values',
  $$select pg_temp.save('{"notes": "Neu"}', null)$$, 'instruction_item_details_stale');

select pg_temp.expect_stale_after('a save over an added requirement', $$
  insert into public.job_instruction_item_evidence_requirements
    (organization_id, instruction_item_id, description, document_category, sort_order)
  values ('15380000-0000-4000-8000-000000000010', '15380000-0000-4000-8000-000000000030',
    'Foto erforderlich', 'photo', 8)$$);
select pg_temp.expect_stale_after('a save over a removed requirement', $$
  delete from public.job_instruction_item_evidence_requirements
  where id = '15380000-0000-4000-8000-000000000040'$$);
select pg_temp.expect_stale_after('a save over another requirement text', $$
  update public.job_instruction_item_evidence_requirements set description = 'Foto vom Zähler'
  where id = '15380000-0000-4000-8000-000000000041'$$);
select pg_temp.expect_stale_after('a save over another requirement category', $$
  update public.job_instruction_item_evidence_requirements set document_category = 'other'
  where id = '15380000-0000-4000-8000-000000000041'$$);
select pg_temp.expect_stale_after('a save over another requirement order', $$
  update public.job_instruction_item_evidence_requirements set sort_order = 9
  where id = '15380000-0000-4000-8000-000000000041'$$);
select pg_temp.expect_stale_after('a save over an added predecessor', $$
  insert into public.job_instruction_item_dependencies
    (organization_id, predecessor_item_id, dependent_item_id)
  values ('15380000-0000-4000-8000-000000000010', '15380000-0000-4000-8000-000000000033',
    '15380000-0000-4000-8000-000000000030')$$);
select pg_temp.expect_stale_after('a save over a removed predecessor', $$
  delete from public.job_instruction_item_dependencies
  where predecessor_item_id = '15380000-0000-4000-8000-000000000031'$$);
select pg_temp.expect_stale_after('a save over another kind', $$
  update public.job_instruction_items set item_kind = 'task'
  where id = '15380000-0000-4000-8000-000000000030'$$);
select pg_temp.expect_stale_after('a save over another requirement state', $$
  update public.job_instruction_items set requirement_state = 'optional'
  where id = '15380000-0000-4000-8000-000000000030'$$);
select pg_temp.expect_stale_after('a save over a removed group', $$
  update public.job_instruction_items set group_label = null
  where id = '15380000-0000-4000-8000-000000000030'$$);
select pg_temp.expect_stale_after('a save over another note', $$
  update public.job_instruction_items set notes = 'Schnell öffnen'
  where id = '15380000-0000-4000-8000-000000000030'$$);

-- A requirement is fulfilled while the dialog is open. The block is undone afterwards.
do $$
declare
  v_without_it constant jsonb := '{"evidence": [
    {"id": "15380000-0000-4000-8000-000000000040", "description": "Bericht", "document_category": "report"}]}';
begin
  perform public.fulfill_instruction_evidence('15380000-0000-4000-8000-000000000010',
    '15380000-0000-4000-8000-000000000001', '15380000-0000-4000-8000-000000000060',
    '15380000-0000-4000-8000-000000000041', '15380000-0000-4000-8000-000000000050', null, null);
  perform pg_temp.expect_refusal('the removal of a requirement fulfilled since',
    format('select pg_temp.save(%L)', v_without_it), 'instruction_item_details_stale');
  perform pg_temp.save('{"notes": "Neu"}');
  if not exists (select 1 from public.job_instruction_item_evidence_fulfillments
    where id = '15380000-0000-4000-8000-000000000060' and removed_at is null)
  then raise exception 'an edit beside a new fulfillment lost it'; end if;
  perform pg_temp.save(v_without_it || '{"notes": "Neu"}', pg_temp.opened()
    || '{"notes": "Neu", "fulfillment_ids": ["15380000-0000-4000-8000-000000000060"]}');
  if exists (select 1 from public.job_instruction_item_evidence_requirements
    where id = '15380000-0000-4000-8000-000000000041')
  then raise exception 'a requirement whose fulfillment was seen was not removed'; end if;
  raise exception using errcode = 'WF001';
exception when sqlstate 'WF001' then null;
end;
$$;

-- A removal moves the requirements behind it up, and the new one takes the place after the last
-- (werk-flow/werkflow-planning#1573). No moved requirement meets a place that another still holds,
-- also when the table holds the rows against their order. Each case is undone afterwards.
do $$
declare
  v_step constant uuid := '15380000-0000-4000-8000-000000000030';
  v_three constant jsonb := '[
    {"id": "15380000-0000-4000-8000-000000000042", "description": "Erstes", "document_category": "photo"},
    {"id": "15380000-0000-4000-8000-000000000043", "description": "Zweites", "document_category": "photo"},
    {"id": "15380000-0000-4000-8000-000000000044", "description": "Drittes", "document_category": "photo"}]';
  v_new constant jsonb :=
    '{"id": "15380000-0000-4000-8000-0000000000cc", "description": "Neues", "document_category": "photo"}';
  v_case record;
  v_wanted jsonb;
  v_result jsonb;
begin
  for v_case in
    select removed, adds from generate_series(0, 2) removed, unnest(array[false, true]) adds
  loop
    begin
      delete from public.job_instruction_item_evidence_requirements where instruction_item_id = v_step;
      insert into public.job_instruction_item_evidence_requirements
        (id, organization_id, instruction_item_id, description, document_category, sort_order)
      select (entry ->> 'id')::uuid, '15380000-0000-4000-8000-000000000010', v_step,
        entry ->> 'description', entry ->> 'document_category', place - 1
      from jsonb_array_elements(v_three) with ordinality evidence(entry, place) order by place desc;

      v_wanted := (v_three - v_case.removed) || case when v_case.adds then jsonb_build_array(v_new) else '[]' end;
      begin
        perform pg_temp.save(jsonb_build_object('evidence', v_wanted),
          pg_temp.opened() || jsonb_build_object('evidence', v_three));
      exception when unique_violation then
        raise exception 'a save without requirement % (one added: %) met a held place',
          v_case.removed + 1, v_case.adds;
      end;
      select jsonb_agg(jsonb_build_array(description, sort_order) order by sort_order) into v_result
      from public.job_instruction_item_evidence_requirements where instruction_item_id = v_step;
      if v_result is distinct from (select jsonb_agg(jsonb_build_array(entry ->> 'description', place - 1) order by place)
        from jsonb_array_elements(v_wanted) with ordinality wanted(entry, place))
      then raise exception 'a save without requirement % (one added: %) stored %',
        v_case.removed + 1, v_case.adds, v_result; end if;
      raise exception using errcode = 'WF001';
    exception when sqlstate 'WF001' then null;
    end;
  end loop;
end;
$$;

-- A tick, a move, a renamed predecessor and other sort_order numbers refuse nobody.
do $$
declare
  v_step constant uuid := '15380000-0000-4000-8000-000000000030';
  v_saved jsonb;
begin
  perform public.set_instruction_item_completion('15380000-0000-4000-8000-000000000010',
    '15380000-0000-4000-8000-000000000001', step, 0, true)
  from unnest(array['15380000-0000-4000-8000-000000000031', '15380000-0000-4000-8000-000000000032', v_step]) step;
  update public.job_instruction_items set sort_order = 9 where id = v_step;
  update public.job_instruction_items set content = 'Leitung spülen'
  where id = '15380000-0000-4000-8000-000000000031';

  -- One requirement goes and a new one comes, so its stored id is not the dialog's.
  perform pg_temp.save('{"notes": " Neu ", "group_label": "", "evidence": [
    {"id": "15380000-0000-4000-8000-000000000041", "description": "Foto vom Ventil", "document_category": "photo"},
    {"id": "15380000-0000-4000-8000-0000000000aa", "description": "Foto vom Raum", "document_category": "photo"}],
    "predecessor_item_ids": ["15380000-0000-4000-8000-000000000031", "15380000-0000-4000-8000-000000000033"]}');
  if not exists (select 1 from public.job_instruction_items
      where id = v_step and notes = 'Neu' and group_label is null and is_completed)
    or (select array_agg(description order by sort_order) from public.job_instruction_item_evidence_requirements
      where instruction_item_id = v_step) is distinct from array['Foto vom Ventil', 'Foto vom Raum']
    or (select array_agg(predecessor_item_id order by predecessor_item_id)
      from public.job_instruction_item_dependencies where dependent_item_id = v_step)
      is distinct from array['15380000-0000-4000-8000-000000000031', '15380000-0000-4000-8000-000000000033']::uuid[]
  then raise exception 'a step nobody else changed was not saved'; end if;

  -- The answer was lost: the same save again succeeds and writes nothing.
  v_saved := pg_temp.stored();
  perform pg_temp.save('{"notes": " Neu ", "group_label": "", "evidence": [
    {"id": "15380000-0000-4000-8000-000000000041", "description": "Foto vom Ventil", "document_category": "photo"},
    {"id": "15380000-0000-4000-8000-0000000000aa", "description": "Foto vom Raum", "document_category": "photo"}],
    "predecessor_item_ids": ["15380000-0000-4000-8000-000000000033", "15380000-0000-4000-8000-000000000031"]}');
  if pg_temp.stored() is distinct from v_saved then
    raise exception 'the same save again wrote a row';
  end if;
end;
$$;

-- A requirement replaced by a new one with the same words is a change, not the same save again.
do $$
declare
  v_shown jsonb := pg_temp.opened() || jsonb_build_object('notes', 'Neu', 'group_label', null,
    'predecessor_item_ids', jsonb_build_array(
      '15380000-0000-4000-8000-000000000033', '15380000-0000-4000-8000-000000000031'),
    'evidence', (select jsonb_agg(jsonb_build_object(
        'id', id, 'description', description, 'document_category', document_category) order by sort_order)
      from public.job_instruction_item_evidence_requirements
      where instruction_item_id = '15380000-0000-4000-8000-000000000030'));
begin
  perform pg_temp.save(v_shown || '{"evidence": [
    {"id": "15380000-0000-4000-8000-0000000000bb", "description": "Foto vom Ventil", "document_category": "photo"}]}',
    v_shown);
  if (select array_agg(id = '15380000-0000-4000-8000-000000000041')
    from public.job_instruction_item_evidence_requirements
    where instruction_item_id = '15380000-0000-4000-8000-000000000030') is distinct from array[false]
  then raise exception 'a replaced requirement kept the old one'; end if;
end;
$$;

reset role;

do $$
declare
  v_function constant text :=
    'public.update_shown_instruction_item_details(uuid, uuid, uuid, jsonb, text, text, text, text, jsonb, uuid[])';
begin
  if has_function_privilege('service_role', v_function, 'execute') is distinct from true then
    raise exception 'service_role cannot save the shown step details';
  end if;
  if has_function_privilege('anon', v_function, 'execute') is distinct from false
    or has_function_privilege('authenticated', v_function, 'execute') is distinct from false then
    raise exception 'a browser role can save the shown step details';
  end if;
end;
$$;

rollback;
