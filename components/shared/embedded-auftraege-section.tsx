'use client';

import { Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { CreateJobDialog } from '@/components/auftraege/forms/create-job-dialog';
import { CreateAuftragProjectDialog } from '@/components/auftraege/forms/create-auftrag-project-dialog';
import type { NextVisits } from '@/lib/jobs/shown-date';
import type { Job, ProjectWithDetails } from '@/lib/jobs/types';
import type { ClientSelectItem } from '@/components/auftraege/shared/client-select-with-create';
import type { AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import type { OrgMemberOption } from '@/components/auftraege/shared/employee-multi-select';
import type { ListOwner } from '@/components/auftraege/list/filter-bar-fields';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { Section } from '@/components/shared/section';
import { EmbeddedAuftraegeLists } from '@/components/shared/embedded-auftraege-lists';
import { useEmbeddedAuftraegeMutations } from '@/components/shared/use-embedded-auftraege-mutations';
import {
  useEmbeddedAuftraegeEntries,
  useEmbeddedAuftraegeListState,
} from '@/components/shared/use-embedded-auftraege-state';

interface EmbeddedAuftraegeSectionProps {
  title: string;
  jobs: Job[];
  projects: ProjectWithDetails[];
  clientMap: Record<string, string>;
  jobAssignmentMap?: Record<string, string[]>;
  /** Null for a failed read; a row then shows its planned date. */
  nextVisits: NextVisits | null;
  members: OrgMemberOption[];
  isAdminOrManager: boolean;
  /** Whose list this is; the filter then has no field for it. */
  listOf: ListOwner;
  hideClientColumn?: boolean;
  /** The customer new work starts with, as the page shows it. */
  defaultClient?: ClientSelectItem | undefined;
  defaultEmployeeIds?: string[] | undefined;
  /** Makes the client field in create dialogs read-only. */
  readOnlyClient?: boolean | undefined;
  /** When true, project creation is hidden from the create dropdown. */
  hideProjectCreation?: boolean | undefined;
  /** Hide project rows without a listed job. */
  hideEmptyProjects?: boolean;
  emptyTitle: string;
  /** Why the list is empty, as `EmptyState`'s reason. */
  emptyReason: string;
  visibleColumns: AuftraegeColumnId[];
}

/** The job or project dialog of the list. */
function CreateDialog({
  hideProjectCreation,
  entries,
  mutations,
  ...dialog
}: Pick<
  EmbeddedAuftraegeSectionProps,
  'hideProjectCreation' | 'members' | 'defaultClient' | 'defaultEmployeeIds' | 'readOnlyClient'
> & {
  entries: ReturnType<typeof useEmbeddedAuftraegeEntries>;
  mutations: ReturnType<typeof useEmbeddedAuftraegeMutations>;
}) {
  const open = { open: entries.createDialogOpen, onOpenChange: entries.setCreateDialogOpen };
  if (hideProjectCreation)
    return <CreateJobDialog {...dialog} {...open} onJobCreated={mutations.handleJobCreated} />;
  return (
    <CreateAuftragProjectDialog
      {...dialog}
      {...open}
      jobs={entries.jobs}
      onJobCreated={mutations.handleJobCreated}
      onProjectCreated={mutations.handleProjectCreated}
    />
  );
}

/** The heading's step and the empty list's, which stands there instead while no work is unfinished. */
function createSteps(allowed: boolean, jobsOnly: boolean, create: () => void) {
  if (!allowed) return { nextStep: { nextStep: 'Aufträge legt das Büro an.' } };
  const label = jobsOnly ? 'Auftrag erstellen' : 'Erstellen';
  return {
    action: { label: 'Erstellen', name: label, icon: Plus, onClick: create },
    nextStep: {
      action: (
        <Button variant="outline" onClick={create}>
          {label}
        </Button>
      ),
    },
  };
}

/** What a row's menu changed, applied to the list at once. */
const rowChanges = (mutations: ReturnType<typeof useEmbeddedAuftraegeMutations>) => ({
  onJobUpdated: mutations.handleJobEdited,
  onJobDeleted: mutations.handleJobDelete,
  onProjectUpdated: mutations.handleProjectEdited,
  onProjectDeleted: mutations.handleProjectDelete,
});

const VisitsUnread = () => (
  <RegionLoadError title="Die nächsten Einsätze konnten nicht geladen werden" className="mb-4">
    Die Liste zeigt stattdessen das geplante Datum.
  </RegionLoadError>
);

/** The work of one customer or one person: the unfinished, the parked and the archived. */
export function EmbeddedAuftraegeSection({
  title,
  jobs: initialJobs,
  projects: initialProjects,
  jobAssignmentMap: initialJobAssignmentMap = {},
  nextVisits: visits,
  listOf,
  hideClientColumn,
  hideEmptyProjects = false,
  ...props
}: EmbeddedAuftraegeSectionProps) {
  const { clientMap, members, isAdminOrManager, visibleColumns, hideProjectCreation } = props;
  const nextVisits = visits ?? undefined;
  const listState = useEmbeddedAuftraegeListState();
  const entries = useEmbeddedAuftraegeEntries(listState, {
    initialJobs,
    initialProjects,
    clientMap,
    initialJobAssignmentMap,
    hideEmptyProjects,
    visibleColumns,
    nextVisits,
  });
  const mutations = useEmbeddedAuftraegeMutations(
    entries.setJobs,
    entries.setRawProjects,
    entries.setJobAssignmentMap,
  );
  const unfinished = entries.activeStatusCounts.alle;
  const { action, nextStep } = createSteps(isAdminOrManager, Boolean(hideProjectCreation), () =>
    entries.setCreateDialogOpen(true),
  );
  const lists = (
    <>
      {!nextVisits && <VisitsUnread />}
      <EmbeddedAuftraegeLists
        listState={listState}
        entries={entries}
        nextStep={nextStep}
        listOf={listOf}
        rows={{
          clientMap,
          jobAssignmentMap: entries.jobAssignmentMap,
          nextVisits,
          members,
          isAdminOrManager,
          hideClientColumn,
          visibleColumns,
          ...rowChanges(mutations),
        }}
      />
    </>
  );

  return (
    <>
      <Section
        title={title}
        {...(unfinished > 0 && { count: unfinished, ...(action && { action }) })}
        state={
          entries.unifiedEntries.length === 0
            ? { kind: 'empty', empty: { title: props.emptyTitle, reason: props.emptyReason, ...nextStep } }
            : { kind: 'ready', content: lists }
        }
      />
      {isAdminOrManager && (
        <CreateDialog
          hideProjectCreation={hideProjectCreation}
          entries={entries}
          mutations={mutations}
          members={members}
          defaultClient={props.defaultClient}
          defaultEmployeeIds={props.defaultEmployeeIds}
          readOnlyClient={props.readOnlyClient}
        />
      )}
    </>
  );
}
