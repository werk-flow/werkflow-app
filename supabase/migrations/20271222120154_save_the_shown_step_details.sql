-- Saving a step's details covers only what the person saw (werk-flow/werkflow-planning#1538).
-- update_instruction_item_details writes every field and deletes each evidence requirement
-- and predecessor its lists do not name, so a dialog opened before somebody else's change
-- took that change back.
--
-- The new function takes the values the dialog opened with, p_shown, and refuses with
-- instruction_item_details_stale when the step holds others. It compares what a person sees:
-- evidence by id, text, category and order, never by its sort_order number, and the
-- predecessors as a set. A tick, a move and a renamed predecessor change none of these values.
-- A fulfilled requirement refuses only a save that removes it, because its fulfillment would go
-- with it, and only when p_shown does not name that fulfillment.
--
-- Locks, until the write commits: the actor's current access (app_private.lock_office_actor),
-- then the step's job or project, then the step, as app_private.lock_instruction_list orders
-- them for a reorder, a new step and a delete. The job's or project's lock holds off those
-- list changes, so no predecessor goes between the comparison and the write; the step's lock
-- holds off update_instruction_item_details, which takes it first. The job or project is
-- locked `for update` at once, because that function, which does the write, takes it so.
-- fulfill_instruction_evidence locks neither, only the requirement through its foreign key, so
-- the requirements a save removes are locked before their fulfillments are read.
-- A field worker's tick (set_instruction_item_completion) still locks the step before its job.
--
-- A step that already holds the new values is the same save again, after its answer was lost:
-- it succeeds and writes nothing. The database gives a new requirement its own id, so one that
-- p_shown does not name is recognized by its text, category and place.
--
-- The actor's access and the organization are checked before any answer about the step's values.
--
-- Expand-only: the previous build calls update_instruction_item_details, which stays as it is.
-- Once a release has replaced that build, a later migration moves its body in here and drops it.
--
-- Refusals: not_authorized, instruction_item_details_stale and those of
-- update_instruction_item_details.

-- p_shown: {"item_kind", "requirement_state", "group_label", "notes",
--   "evidence": [{"id", "description", "document_category"}] in the shown order,
--   "predecessor_item_ids": [id] in any order,
--   "fulfillment_ids": [id] of the live fulfillments; without the key, none was seen}.
create function public.update_shown_instruction_item_details(
  p_organization_id uuid,
  p_instruction_item_id uuid,
  p_actor_id uuid,
  p_shown jsonb,
  p_item_kind text,
  p_requirement_state text,
  p_group_label text,
  p_notes text,
  p_evidence jsonb,
  p_predecessor_item_ids uuid[]
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_job_id uuid;
  v_project_id uuid;
  v_item public.job_instruction_items;
  v_shown_evidence_ids uuid[];
  v_shown_fulfillment_ids uuid[];
  v_kept_evidence_ids uuid[];
  v_shown jsonb;
  v_current jsonb;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);

  select item.job_id, item.project_id into v_job_id, v_project_id
  from public.job_instruction_items item
  where item.id = p_instruction_item_id and item.organization_id = p_organization_id;
  if not found then raise exception 'item_not_found'; end if;
  if v_job_id is not null then
    perform 1 from public.jobs job
    where job.id = v_job_id and job.organization_id = p_organization_id
    for update;
  else
    perform 1 from public.projects project
    where project.id = v_project_id and project.organization_id = p_organization_id
    for update;
  end if;
  select * into v_item from public.job_instruction_items item
  where item.id = p_instruction_item_id and item.organization_id = p_organization_id
    and item.job_id is not distinct from v_job_id and item.project_id is not distinct from v_project_id
  for update;
  if not found then raise exception 'item_not_found'; end if;

  v_shown_evidence_ids := array(
    select (entry ->> 'id')::uuid from jsonb_array_elements(p_shown -> 'evidence') entry
  );
  v_shown_fulfillment_ids := array(
    select entry::uuid from jsonb_array_elements_text(p_shown -> 'fulfillment_ids') entry
  );
  v_shown := (p_shown - 'fulfillment_ids') || jsonb_build_object('predecessor_item_ids', (
    select coalesce(jsonb_agg(shown.id order by shown.id), '[]')
    from (
      select entry::uuid as id from jsonb_array_elements_text(p_shown -> 'predecessor_item_ids') entry
    ) shown
  ));
  -- A requirement that p_shown does not name has a null id here and among the new values.
  v_current := jsonb_build_object(
    'item_kind', v_item.item_kind,
    'requirement_state', v_item.requirement_state,
    'group_label', v_item.group_label,
    'notes', v_item.notes,
    'evidence', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', case when requirement.id = any(v_shown_evidence_ids) then requirement.id end,
        'description', requirement.description,
        'document_category', requirement.document_category
      ) order by requirement.sort_order), '[]')
      from public.job_instruction_item_evidence_requirements requirement
      where requirement.organization_id = p_organization_id
        and requirement.instruction_item_id = p_instruction_item_id
    ),
    'predecessor_item_ids', (
      select coalesce(jsonb_agg(dependency.predecessor_item_id order by dependency.predecessor_item_id), '[]')
      from public.job_instruction_item_dependencies dependency
      where dependency.organization_id = p_organization_id
        and dependency.dependent_item_id = p_instruction_item_id
    )
  );

  if v_current = jsonb_build_object(
    'item_kind', p_item_kind,
    'requirement_state', p_requirement_state,
    'group_label', nullif(btrim(p_group_label), ''),
    'notes', nullif(btrim(p_notes), ''),
    'evidence', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', case when incoming.id = any(v_shown_evidence_ids) then incoming.id end,
        'description', btrim(incoming.description),
        'document_category', incoming.document_category
      ) order by incoming.sort_order), '[]')
      from jsonb_to_recordset(p_evidence) incoming(
        id uuid, description text, document_category text, sort_order integer
      )
    ),
    'predecessor_item_ids', (
      select coalesce(jsonb_agg(predecessor_id order by predecessor_id), '[]')
      from unnest(p_predecessor_item_ids) predecessor_id
    )
  ) then
    return;
  end if;
  if v_current is distinct from v_shown then raise exception 'instruction_item_details_stale'; end if;

  v_kept_evidence_ids := array(
    select (entry ->> 'id')::uuid from jsonb_array_elements(p_evidence) entry where entry ->> 'id' is not null
  );
  perform 1 from public.job_instruction_item_evidence_requirements requirement
  where requirement.organization_id = p_organization_id
    and requirement.instruction_item_id = p_instruction_item_id
    and requirement.id <> all (v_kept_evidence_ids)
  for update;
  -- Its own statement, so it sees a fulfillment that committed while the lock waited.
  if exists (
    select 1 from public.job_instruction_item_evidence_requirements requirement
    join public.job_instruction_item_evidence_fulfillments fulfillment
      on fulfillment.evidence_requirement_id = requirement.id
    where requirement.organization_id = p_organization_id
      and requirement.instruction_item_id = p_instruction_item_id
      and requirement.id <> all (v_kept_evidence_ids)
      and fulfillment.removed_at is null
      and fulfillment.id <> all (v_shown_fulfillment_ids)
  ) then
    raise exception 'instruction_item_details_stale';
  end if;

  perform public.update_instruction_item_details(
    p_organization_id, p_instruction_item_id, p_actor_id, p_item_kind, p_requirement_state,
    p_group_label, p_notes, p_evidence, p_predecessor_item_ids
  );
end;
$$;

revoke all on function public.update_shown_instruction_item_details(
  uuid, uuid, uuid, jsonb, text, text, text, text, jsonb, uuid[]
) from public, anon, authenticated;
grant execute on function public.update_shown_instruction_item_details(
  uuid, uuid, uuid, jsonb, text, text, text, text, jsonb, uuid[]
) to service_role;
