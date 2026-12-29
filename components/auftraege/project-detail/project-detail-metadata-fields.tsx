import type { Dispatch, SetStateAction } from 'react';

import { StatusPill } from '@/components/ui/badge';
import type { MetadataField } from '@/components/shared/metadata-section';
import type { DerivedProjectStatus, Project } from '@/lib/jobs/types';
import { updateProject } from '@/lib/projects/actions';
import { formatGermanDate, formatBerlinDateTime } from '@/lib/utils';
import { projectStatusPills } from '../job-status';

type ProjectDetailMetadataOptions = {
  project: Project;
  liveProject: Project;
  liveDerivedStatus: DerivedProjectStatus;
  isAdminOrManager: boolean;
  setLiveProject: Dispatch<SetStateAction<Project>>;
};

/** The "Details" fields of a project; inline edits adopt the saved project. */
export function buildProjectDetailMetadataFields(options: ProjectDetailMetadataOptions): MetadataField[] {
  const { liveProject, liveDerivedStatus, isAdminOrManager } = options;
  const { word, withOrigin } = projectStatusPills(liveProject, liveDerivedStatus.statusByJobs);
  const origin = withOrigin.children.slice(word.children.length);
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
          <span className="flex flex-wrap items-center gap-x-1.5">
            <StatusPill {...word} />
            <span className="text-xs text-muted-foreground">{origin}</span>
          </span>
        ) : (
          <StatusPill {...withOrigin} />
        ),
    },
    ...projectPlannedDateFields(options),
    {
      label: 'Erstellt am',
      value: formatBerlinDateTime(liveProject.createdAt),
    },
  ];
}

function projectTextFields({
  project,
  liveProject,
  isAdminOrManager,
  setLiveProject,
}: ProjectDetailMetadataOptions): MetadataField[] {
  return [
    {
      label: 'Titel',
      value: liveProject.name,
      editableConfig: isAdminOrManager
        ? {
            type: 'text',
            currentValue: liveProject.name,
            onSave: async (v) => {
              const result = await updateProject(project.id, { name: v });
              if (result.success) setLiveProject(result.project);
            },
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
            onSave: async (v) => {
              const result = await updateProject(project.id, { description: v });
              if (result.success) setLiveProject(result.project);
            },
            placeholder: 'Beschreibung hinzufügen…',
            nullable: true,
          }
        : undefined,
    },
  ];
}

function projectPlannedDateFields({
  project,
  liveProject,
  isAdminOrManager,
  setLiveProject,
}: ProjectDetailMetadataOptions): MetadataField[] {
  return [
    {
      label: 'Geplanter Beginn',
      value: formatGermanDate(liveProject.plannedStartDate, { empty: '—' }),
      editableConfig: isAdminOrManager
        ? {
            type: 'date',
            currentValue: liveProject.plannedStartDate ?? '',
            onSave: async (v) => {
              const result = await updateProject(project.id, {
                plannedStartDate: v,
              });
              if (result.success) setLiveProject(result.project);
            },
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
            onSave: async (v) => {
              const result = await updateProject(project.id, {
                plannedEndDate: v,
              });
              if (result.success) setLiveProject(result.project);
            },
            nullable: true,
          }
        : undefined,
    },
  ];
}
