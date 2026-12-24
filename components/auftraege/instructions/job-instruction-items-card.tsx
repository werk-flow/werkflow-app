'use client';

import { useState, type ComponentProps, type ReactElement } from 'react';

import { SectionTitle } from '@/components/shared/section-title';
import { useBanner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { useBusyIds } from '@/hooks/use-busy-id';
import type {
  InstructionListOwner,
  JobInstructionActor,
  JobInstructionItemWithDetails,
} from '@/lib/jobs/types';
import { JobInstructionDraftRow } from './job-instruction-draft-row';
import { instructionDetailsDialog } from './job-instruction-details-lazy-dialog';
import { JobInstructionItemRow } from './job-instruction-item-row';
import { createJobInstructionRowActions } from './job-instruction-row-actions';
import { useJobInstructionDraft } from './use-job-instruction-draft';
import { useJobInstructionItemEditing } from './use-job-instruction-item-editing';
import { useJobInstructionItemList, type RenderedInstructionItem } from './use-job-instruction-item-list';

type JobInstructionItemsCardProps = InstructionListOwner & {
  initialItems: JobInstructionItemWithDetails[];
  isAdminOrManager: boolean;
  currentUserActor: JobInstructionActor | null;
  refreshSignal?: number;
  readOnly?: boolean;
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

  return (
    <>
      <section aria-label="Arbeitsschritte" className="min-w-0">
        {stepsHeading(items, instructionNote(isAdminOrManager, readOnly))}
        <Steps
          items={items}
          isAdminOrManager={isAdminOrManager}
          readOnly={readOnly}
          isBusy={busy.isBusy}
          editing={editing}
          rowActions={rowActions}
          draftState={draftState}
          setDetailsItem={setDetailsItem}
        />
      </section>
      {detailsItem && (
        <instructionDetailsDialog.Dialog
          key={detailsItem.id}
          open
          onOpenChange={() => setDetailsItem(null)}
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

/** The heading, how many steps are done, and the note below. */
function stepsHeading(items: RenderedInstructionItem[], note: string | null) {
  const doneCount = items.filter((item) => item.isCompleted).length;
  return (
    <div className="mb-2.5">
      <div className="flex items-baseline gap-2.5">
        <SectionTitle as="h2" className="text-foreground">
          Arbeitsschritte
        </SectionTitle>
        {items.length > 0 && (
          <span className="text-action tabular-nums text-muted-foreground">
            {`${doneCount} von ${items.length}`}
          </span>
        )}
      </div>
      {note && <p className="text-action text-muted-foreground">{note}</p>}
    </div>
  );
}

type StepsProps = Pick<
  ComponentProps<typeof JobInstructionItemRow>,
  'items' | 'isAdminOrManager' | 'readOnly' | 'isBusy' | 'editing' | 'rowActions' | 'setDetailsItem'
> & { draftState: ReturnType<typeof useJobInstructionDraft> };

/** The steps and the office's draft row. That row always stands there, so only a field worker's list can be empty. */
function Steps({ items, draftState, ...row }: StepsProps) {
  const { draft } = draftState;
  if (items.length === 0 && !draft)
    return (
      <EmptyState
        title="Noch keine Arbeitsschritte vorhanden."
        reason="Das Büro hat für diesen Auftrag keine Schritte angelegt."
        nextStep="Neue Schritte erscheinen hier sofort."
      />
    );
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
function instructionNote(isAdminOrManager: boolean, readOnly: boolean): string | null {
  if (isAdminOrManager)
    return 'Erfasse Schritte direkt als Checkliste. Mit Enter entsteht der nächste Schritt.';
  return readOnly ? 'Die Arbeit ist abgeschlossen. Die Schritte bleiben als Verlauf sichtbar.' : null;
}
