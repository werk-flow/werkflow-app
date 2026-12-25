'use client';

import { EmptyState } from '@/components/ui/empty-state';
import { Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { CreateJobDialog } from '@/components/auftraege/forms/create-job-dialog';
import { CreateAuftragProjectDialog } from '@/components/auftraege/forms/create-auftrag-project-dialog';
import type { Job, ProjectWithDetails } from '@/lib/jobs/types';
import type { ClientSelectItem } from '@/components/auftraege/shared/client-select-with-create';
import type { AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import type { OrgMemberOption } from '@/components/auftraege/shared/employee-multi-select';
import { EmbeddedAuftraegeLists } from '@/components/shared/embedded-auftraege-lists';
import { useEmbeddedAuftraegeMutations } from '@/components/shared/use-embedded-auftraege-mutations';
import {
  useEmbeddedAuftraegeEntries,
  useEmbeddedAuftraegeListState,
  useEmbeddedAuftraegeSortHandlers,
} from '@/components/shared/use-embedded-auftraege-state';

interface EmbeddedAuftraegeSectionProps {
  jobs: Job[];
  projects: ProjectWithDetails[];
  clientMap: Record<string, string>;
  jobAssignmentMap?: Record<string, string[]>;
  members: OrgMemberOption[];
  isAdminOrManager: boolean;
  /** When set, the employee filter shows a locked, read-only field with this label. */
  lockedEmployeeLabel?: string;
  /** When set, the client filter shows a locked, read-only field with this label. */
  lockedClientLabel?: string;
  hideClientColumn?: boolean;
  /** The customer new work starts with, as the page shows it. */
  defaultClient?: ClientSelectItem;
  defaultEmployeeIds?: string[];
  /** Makes the client field in create dialogs read-only. */
  readOnlyClient?: boolean;
  /** When true, project creation is hidden from the create dropdown. */
  hideProjectCreation?: boolean;
  /** Hide project rows without a listed job. */
  hideEmptyProjects?: boolean;
  emptyTitle: string;
  /** Why the list is empty, as `EmptyState`'s reason. */
  emptyReason: string;
  visibleColumns: AuftraegeColumnId[];
}

interface CreateControlsInput {
  isAdminOrManager: boolean;
  hideProjectCreation: boolean | undefined;
  members: OrgMemberOption[];
  defaultClient: ClientSelectItem | undefined;
  defaultEmployeeIds: string[] | undefined;
  readOnlyClient: boolean | undefined;
  entries: ReturnType<typeof useEmbeddedAuftraegeEntries>;
  mutations: ReturnType<typeof useEmbeddedAuftraegeMutations>;
}

/** The list's create button, the empty list's, and their job or project dialog, both only for admin and office. */
function buildCreateControls({
  isAdminOrManager,
  hideProjectCreation,
  members,
  defaultClient,
  defaultEmployeeIds,
  readOnlyClient,
  entries,
  mutations,
}: CreateControlsInput) {
  const { createDialogOpen, setCreateDialogOpen, jobs } = entries;
  const { handleJobCreated, handleProjectCreated } = mutations;

  const label = hideProjectCreation ? 'Auftrag erstellen' : 'Erstellen';
  const createButton = isAdminOrManager ? (
    <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setCreateDialogOpen(true)}>
      <Plus className="size-3.5" />
      <span className="sr-only sm:not-sr-only">{label}</span>
    </Button>
  ) : null;
  // An empty list offers the same step in words on every width.
  const createAction = isAdminOrManager ? (
    <Button variant="outline" onClick={() => setCreateDialogOpen(true)}>
      {label}
    </Button>
  ) : undefined;

  const createDialogs = isAdminOrManager ? (
    <>
      {hideProjectCreation ? (
        <CreateJobDialog
          members={members}
          defaultClient={defaultClient}
          defaultEmployeeIds={defaultEmployeeIds}
          readOnlyClient={readOnlyClient}
          open={createDialogOpen}
          onOpenChange={setCreateDialogOpen}
          onJobCreated={handleJobCreated}
        />
      ) : (
        <CreateAuftragProjectDialog
          members={members}
          jobs={jobs}
          defaultClient={defaultClient}
          defaultEmployeeIds={defaultEmployeeIds}
          readOnlyClient={readOnlyClient}
          open={createDialogOpen}
          onOpenChange={setCreateDialogOpen}
          onJobCreated={handleJobCreated}
          onProjectCreated={handleProjectCreated}
        />
      )}
    </>
  ) : null;

  return { createButton, createAction, createDialogs };
}

export function EmbeddedAuftraegeSection({
  jobs: initialJobs,
  projects: initialProjects,
  clientMap,
  jobAssignmentMap: initialJobAssignmentMap = {},
  members,
  isAdminOrManager,
  lockedEmployeeLabel,
  lockedClientLabel,
  hideClientColumn,
  defaultClient,
  defaultEmployeeIds,
  readOnlyClient,
  hideProjectCreation,
  hideEmptyProjects = false,
  emptyTitle,
  emptyReason,
  visibleColumns,
}: EmbeddedAuftraegeSectionProps) {
  const listState = useEmbeddedAuftraegeListState();
  const entries = useEmbeddedAuftraegeEntries(listState, {
    initialJobs,
    initialProjects,
    clientMap,
    initialJobAssignmentMap,
    hideEmptyProjects,
    visibleColumns,
  });
  const mutations = useEmbeddedAuftraegeMutations(
    entries.setJobs,
    entries.setRawProjects,
    entries.setJobAssignmentMap,
  );
  const sortHandlers = useEmbeddedAuftraegeSortHandlers(listState);

  const { createButton, createAction, createDialogs } = buildCreateControls({
    isAdminOrManager,
    hideProjectCreation,
    members,
    defaultClient,
    defaultEmployeeIds,
    readOnlyClient,
    entries,
    mutations,
  });

  if (entries.unifiedEntries.length === 0) {
    return (
      <>
        <EmptyState
          title={emptyTitle}
          reason={emptyReason}
          {...(createAction ? { action: createAction } : { nextStep: 'Aufträge legt das Büro an.' })}
        />
        {createDialogs}
      </>
    );
  }

  return (
    <EmbeddedAuftraegeLists
      listState={listState}
      entries={entries}
      sortHandlers={sortHandlers}
      mutations={mutations}
      createButton={createButton}
      createAction={createAction}
      createDialogs={createDialogs}
      clientMap={clientMap}
      members={members}
      isAdminOrManager={isAdminOrManager}
      lockedEmployeeLabel={lockedEmployeeLabel}
      lockedClientLabel={lockedClientLabel}
      hideClientColumn={hideClientColumn}
      visibleColumns={visibleColumns}
    />
  );
}
