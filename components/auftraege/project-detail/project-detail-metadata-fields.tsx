import type { Dispatch, SetStateAction } from 'react';

import { StatusPill } from '@/components/ui/badge';
import { MetadataSaveError, savedAsOpened, type MetadataField } from '@/components/shared/metadata-section';
import type { DerivedProjectStatus, Project } from '@/lib/jobs/types';
import { updateProject, type UpdateProjectInput } from '@/lib/projects/actions';
import { formatGermanDate, formatBerlinDateTime } from '@/lib/utils';
import { CHANGED_MEANWHILE } from '@werkflow/copy/action-messages';
import { projectStatusPills } from '../job-status';

type ProjectDetailMetadataOptions = {
  project: Project;
  liveProject: Project;
  liveDerivedStatus: DerivedProjectStatus;
  isAdminOrManager: boolean;
  setLiveProject: Dispatch<SetStateAction<Project>>;
};

/** Saves one field. The section names a colleague's change; any other failure gets its general sentence. */
async function saveProjectField(
  { project, setLiveProject }: Pick<ProjectDetailMetadataOptions, 'project' | 'setLiveProject'>,
  input: UpdateProjectInput,
): Promise<void> {
  const result = await updateProject(project.id, input);
  if (!result.success) {
    throw result.error === 'project_changed'
      ? new MetadataSaveError(CHANGED_MEANWHILE)
      : new Error('Failed to update project');
  }
  setLiveProject(result.project);
}

/** The "Details" fields of a project; inline edits adopt the saved project. */
export function buildProjectDetailMetadataFields(options: ProjectDetailMetadataOptions): MetadataField[] {
  const { liveProject, liveDerivedStatus, isAdminOrManager } = options;
  const { word, origin, withOrigin } = projectStatusPills(liveProject, liveDerivedStatus.statusByJobs);
  return [
    {
      label: 'Projektnummer',
      shortLabel: 'Projektnr.',
      value: <span className="tabular-nums text-xs">{liveProject.projectNumber}</span>,
    },
    ...projectTextFields(options),
    {
      label: 'Status',
      value:
        isAdminOrManager && origin ? (
          <span className="flex flex-wrap items-center gap-1.5">
            <StatusPill {...word} /> <span className="text-xs text-muted-foreground">{origin}</span>
          </span>
        ) : (
          <StatusPill wrap {...withOrigin} />
        ),
    },
    ...projectPlannedDateFields(options),
    {
      label: 'Erstellt am',
      value: formatBerlinDateTime(liveProject.createdAt),
    },
  ].map(savedAsOpened);
}

function projectTextFields(options: ProjectDetailMetadataOptions): MetadataField[] {
  const { liveProject, isAdminOrManager } = options;
  return [
    {
      label: 'Titel',
      value: liveProject.name,
      editableConfig: isAdminOrManager
        ? {
            type: 'text',
            currentValue: liveProject.name,
            onSave: (v) => saveProjectField(options, { name: v, expected: { name: liveProject.name } }),
          }
        : undefined,
    },
    {
      label: 'Beschreibung',
      value: liveProject.description || <span className="text-muted-foreground">Keine Beschreibung</span>,
      editableConfig: isAdminOrManager
        ? {
            type: 'textarea',
            currentValue: liveProject.description ?? '',
            onSave: (v) =>
              saveProjectField(options, {
                description: v,
                expected: { description: liveProject.description },
              }),
            placeholder: 'Beschreibung hinzufügen…',
            nullable: true,
          }
        : undefined,
    },
  ];
}

function projectPlannedDateFields(options: ProjectDetailMetadataOptions): MetadataField[] {
  const { liveProject, isAdminOrManager } = options;
  return [
    {
      label: 'Geplanter Beginn',
      value: formatGermanDate(liveProject.plannedStartDate, { empty: '—' }),
      editableConfig: isAdminOrManager
        ? {
            type: 'date',
            currentValue: liveProject.plannedStartDate ?? '',
            onSave: (v) =>
              saveProjectField(options, {
                plannedStartDate: v,
                expected: { plannedStartDate: liveProject.plannedStartDate },
              }),
            nullable: true,
          }
        : undefined,
    },
    {
      label: 'Geplantes Ende',
      value: formatGermanDate(liveProject.plannedEndDate, { empty: '—' }),
      editableConfig: isAdminOrManager
        ? {
            type: 'date',
            currentValue: liveProject.plannedEndDate ?? '',
            onSave: (v) =>
              saveProjectField(options, {
                plannedEndDate: v,
                expected: { plannedEndDate: liveProject.plannedEndDate },
              }),
            nullable: true,
          }
        : undefined,
    },
  ];
}
