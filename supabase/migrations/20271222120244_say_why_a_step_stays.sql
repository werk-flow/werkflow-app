-- The delete of a step says why it is refused. A step somebody ticked once keeps its history, also when
-- the tick was taken back, and a revision of an Arbeitsnachweis or a Voraussetzung, also a removed one,
-- keeps the step it names. Both were refused before, but by a trigger and a foreign key whose message the
-- app cannot show. The list's lock holds each step `for update`, so no other session ticks or names the
-- step between the check and the delete. Signature, grants and lock order are unchanged.
create or replace function public.delete_instruction_item(p_organization_id uuid, p_item_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_job_id uuid;
  v_project_id uuid;
  v_current_ids uuid[];
begin
  select item.job_id, item.project_id into v_job_id, v_project_id
  from public.job_instruction_items item
  where item.organization_id = p_organization_id and item.id = p_item_id;
  if not found then raise exception 'item_not_found'; end if;

  v_current_ids := app_private.lock_instruction_list(p_organization_id, v_job_id, v_project_id);
  if not p_item_id = any (v_current_ids) then raise exception 'item_not_found'; end if;

  if exists (
    select 1 from public.job_instruction_items item
    where item.organization_id = p_organization_id and item.id = p_item_id and item.completion_version > 0
  ) then raise exception 'instruction_item_was_completed'; end if;
  if exists (
    select 1 from public.work_artifact_revisions revision
    where revision.organization_id = p_organization_id and revision.instruction_item_id = p_item_id
  ) or exists (
    select 1 from public.work_dependencies dependency
    where dependency.organization_id = p_organization_id
      and dependency.predecessor_instruction_item_id = p_item_id
  ) then raise exception 'instruction_item_is_referenced'; end if;

  delete from public.job_instruction_items item
  where item.organization_id = p_organization_id and item.id = p_item_id;
  perform app_private.write_instruction_order(p_organization_id, array_remove(v_current_ids, p_item_id));
end;
$$;
