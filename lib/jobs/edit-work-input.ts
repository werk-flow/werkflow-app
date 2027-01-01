import type { UpdateProjectInput } from '@/lib/projects/actions';
import { toLocalDateString } from '@/lib/utils';
import type { Project } from './types';

type FieldValue = string | number | string[] | null;

/** A value as its field shows it: blank counts as empty, and a team has no order. */
function comparedValue(value: FieldValue): FieldValue {
  if (Array.isArray(value)) return value.toSorted().join();
  return (typeof value === 'string' ? value.trim() : value) || null;
}

/** The fields the edit shows differently, and the value each of them opened with. */
export function changedFields<
  Opened extends Record<keyof Opened, FieldValue>,
  Edited extends Record<keyof Opened, FieldValue>,
>(opened: Opened, edited: Edited): { changes: Partial<Edited>; expected: Partial<Opened> } {
  const changes: Partial<Edited> = { ...edited };
  const expected: Partial<Opened> = { ...opened };
  for (const field in opened) {
    if (comparedValue(opened[field]) !== comparedValue(edited[field])) continue;
    delete changes[field];
    delete expected[field];
  }
  return { changes, expected };
}

type ProjectDraft = Required<Omit<UpdateProjectInput, 'plannedStartDate' | 'plannedEndDate'>> & {
  plannedStartDate: Date | undefined;
  plannedEndDate: Date | undefined;
};

/**
 * The update of the draft against the project. A field is sent when it
 * differs from the project, an empty string included: the action stores ''
 * as null, so clearing a description, customer, number or date is an update,
 * not an omission.
 */
export function editProjectUpdateInput(
  project: Pick<Project, keyof ProjectDraft>,
  form: ProjectDraft,
): UpdateProjectInput {
  const { name, description, clientId, siteId, contactId, projectNumber, plannedStartDate, plannedEndDate } =
    form;
  const nextDescription = description.trim();
  const nextClientId = clientId && clientId !== 'none' ? clientId : '';
  const nextProjectNumber = projectNumber.trim();
  const nextPlannedStartDate = plannedStartDate ? toLocalDateString(plannedStartDate) : '';
  const nextPlannedEndDate = plannedEndDate ? toLocalDateString(plannedEndDate) : '';
  return {
    name: name.trim(),
    siteId,
    contactId,
    ...(nextDescription !== (project.description ?? '') ? { description: nextDescription } : {}),
    ...(nextClientId !== (project.clientId ?? '') ? { clientId: nextClientId } : {}),
    ...(nextProjectNumber !== (project.projectNumber ?? '') ? { projectNumber: nextProjectNumber } : {}),
    ...(nextPlannedStartDate !== (project.plannedStartDate ?? '')
      ? { plannedStartDate: nextPlannedStartDate }
      : {}),
    ...(nextPlannedEndDate !== (project.plannedEndDate ?? '') ? { plannedEndDate: nextPlannedEndDate } : {}),
  };
}
