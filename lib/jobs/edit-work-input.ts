import type { CreateProjectInput, UpdateProjectInput } from '@/lib/projects/actions';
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

type ProjectDraft = Required<
  Omit<CreateProjectInput, 'plannedStartDate' | 'plannedEndDate' | 'templateVersionId'>
> & {
  plannedStartDate: Date | undefined;
  plannedEndDate: Date | undefined;
};

type OpenedProject = Pick<Project, keyof ProjectDraft>;

export function openedProjectCustomer({
  clientId,
  siteId,
  contactId,
}: OpenedProject): Pick<Project, 'clientId' | 'siteId' | 'contactId'> {
  return { clientId, siteId, contactId };
}

/** An empty string clears a value. A draft with no field changes can still change job links. */
export function editProjectUpdateInput(
  project: OpenedProject,
  form: ProjectDraft,
): UpdateProjectInput | null {
  const opened = {
    name: project.name,
    description: project.description,
    projectNumber: project.projectNumber,
    plannedStartDate: project.plannedStartDate,
    plannedEndDate: project.plannedEndDate,
    ...openedProjectCustomer(project),
  };
  const { changes, expected } = changedFields(opened, {
    name: form.name.trim(),
    description: form.description.trim(),
    projectNumber: form.projectNumber.trim(),
    plannedStartDate: form.plannedStartDate ? toLocalDateString(form.plannedStartDate) : '',
    plannedEndDate: form.plannedEndDate ? toLocalDateString(form.plannedEndDate) : '',
    clientId: form.clientId === 'none' ? '' : form.clientId,
    siteId: form.siteId,
    contactId: form.contactId,
  });
  if (Object.keys(changes).length === 0) return null;
  if (changes.clientId !== undefined) {
    Object.assign(expected, openedProjectCustomer(project));
    // Another customer clears both anyway. Sent, they would refuse a repeat after a colleague chose new ones.
    if (!changes.siteId) delete changes.siteId;
    if (!changes.contactId) delete changes.contactId;
  } else if (changes.siteId !== undefined || changes.contactId !== undefined)
    expected.clientId = project.clientId;
  return { ...changes, expected };
}
