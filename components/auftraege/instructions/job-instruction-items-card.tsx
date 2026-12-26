'use client';

import { useState, type ComponentProps, type ReactElement } from 'react';

import { JobSectionHeading } from '@/components/auftraege/shared/job-section-heading';
import { useBanner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { useBusyIds } from '@/hooks/use-busy-id';
import type {
  InstructionListOwner,
  JobInstructionActor,
  JobInstructionItemWithDetails,
} from '@/lib/jobs/types';
import { JobInstructionDraftRow } from './job-instruction-draft-row';
import { lazyInstructionItemDetailsDialog } from './job-instruction-item-details-lazy';
import { JobInstructionItemRow } from './job-instruction-item-row';
import { createJobInstructionRowActions } from './job-instruction-row-actions';
import { useJobInstructionDraft } from './use-job-instruction-draft';
import { useJobInstructionItemEditing } from './use-job-instruction-item-editing';
import { useJobInstructionItemList } from './use-job-instruction-item-list';

type JobInstructionItemsCardProps = InstructionListOwner & {
  initialItems: JobInstructionItemWithDetails[];
  isAdminOrManager: boolean;
  currentUserActor: JobInstructionActor | null;
  refreshSignal?: number;
  /** `completed` where the finished work is the known reason; `true` for any other. */
  readOnly?: boolean | 'completed';
};

export function JobInstructionItemsCard({
  jobId,
  projectId,
  initialItems,
  isAdminOrManager,
  currentUserActor,
  refreshSignal = 0,
  readOnly = false,
}: JobInstructionItemsCardProps): ReactElement {
  const [detailsItem, setDetailsItem] = useState<JobInstructionItemWithDetails | null>(null);
  const { showBanner } = useBanner();
  // One busy set for every row mutation (toggle, edit, delete, reorder, and
  // the optimistic create row): the spinner sits on the affected row and the
  // other rows stay usable.
  const busy = useBusyIds();
  const owner: InstructionListOwner = projectId !== undefined ? { projectId } : { jobId };

  function showErrorBanner(message: string) {
    showBanner({ variant: 'error', message });
  }

  const itemList = useJobInstructionItemList({
    owner,
    initialItems,
    refreshSignal,
  });
  const { items, replaceItem } = itemList;
  const draftState = useJobInstructionDraft({
    owner,
    isAdminOrManager,
    currentUserActor,
    itemList,
    runOnRow: busy.run,
    showErrorBanner,
  });
  const editing = useJobInstructionItemEditing({
    itemList,
    runOnRow: busy.run,
    isBusy: busy.isBusy,
    showErrorBanner,
  });
  const rowActions = createJobInstructionRowActions({
    owner,
    currentUserActor,
    itemList,
    busy,
    showErrorBanner,
  });

  const doneCount = items.filter((item) => item.isCompleted).length;

  return (
    <>
      <section aria-label="Arbeitsschritte" className="min-w-0">
        <JobSectionHeading
          title="Arbeitsschritte"
          count={items.length && `${doneCount} von ${items.length}`}
          note={instructionNote(isAdminOrManager, items.length > 0 && readOnly)}
        />
        <Steps
          items={items}
          isAdminOrManager={isAdminOrManager}
          readOnly={readOnly !== false}
          isBusy={busy.isBusy}
          editing={editing}
          rowActions={rowActions}
          draftState={draftState}
          setDetailsItem={setDetailsItem}
        />
      </section>
      {detailsItem && (
        <lazyInstructionItemDetailsDialog.Dialog
          key={detailsItem.id}
          open
          onOpenChange={(open) => !open && setDetailsItem(null)}
          item={detailsItem}
          allItems={items}
          onSaved={(item) => {
            replaceItem(item);
            setDetailsItem(null);
            showBanner({ variant: 'success', message: 'Schrittdetails gespeichert.' });
          }}
        />
      )}
    </>
  );
}

type StepsProps = Pick<
  ComponentProps<typeof JobInstructionItemRow>,
  'items' | 'isAdminOrManager' | 'readOnly' | 'isBusy' | 'editing' | 'rowActions' | 'setDetailsItem'
> & { draftState: ReturnType<typeof useJobInstructionDraft> };

/** The steps and the office's draft row. That row always stands there, so only a field worker's list can be empty. */
function Steps({ items, draftState, ...row }: StepsProps) {
  const { draft } = draftState;
  if (items.length === 0 && !draft) {
    const reason = 'Das Büro hat für diesen Auftrag keine Schritte angelegt.';
    return row.readOnly ? (
      <EmptyState title="Keine Arbeitsschritte vorhanden." reason={reason} done />
    ) : (
      <EmptyState
        title="Noch keine Arbeitsschritte vorhanden."
        reason={reason}
        nextStep="Neue Schritte erscheinen hier sofort."
      />
    );
  }
  return (
    <ul>
      {items.map((item) => (
        <JobInstructionItemRow
          key={item.id}
          item={item}
          items={items}
          focusDraft={draftState.focusDraft}
          {...row}
        />
      ))}
      {draft && (
        <JobInstructionDraftRow
          key={draft.draftId}
          draft={draft}
          items={items}
          setDraft={draftState.setDraft}
          draftTextareaRef={draftState.draftTextareaRef}
          handleCreateDraft={draftState.handleCreateDraft}
        />
      )}
    </ul>
  );
}

/** What the boxes and labels do not say themselves; a field worker's open list needs no word. */
function instructionNote(isAdminOrManager: boolean, readOnly: boolean | 'completed'): string | null {
  if (isAdminOrManager)
    return 'Erfasse Schritte direkt als Checkliste. Mit Enter entsteht der nächste Schritt.';
  if (readOnly === 'completed')
    return 'Die Arbeit ist abgeschlossen. Die Schritte bleiben als Verlauf sichtbar.';
  return readOnly ? 'Du kannst die Schritte hier nur ansehen.' : null;
}
