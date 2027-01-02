'use client';

import { ArrowDown, ArrowUp, SlidersHorizontal, Trash2 } from 'lucide-react';

import { useContext } from 'react';
import { FieldHistorySlot } from '@/components/shared/field-record-slots';
import { ChecklistRow } from '@/components/shared/checklist-row';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { JobInstructionItemWithDetails } from '@/lib/jobs/types';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { cn, formatBerlinDateTime } from '@/lib/utils';
import { lazyInstructionItemDetailsDialog } from './job-instruction-item-details-lazy';
import type { JobInstructionRowActions } from './job-instruction-row-actions';
import { INSTRUCTION_TEXTAREA_CLASS, resizeTextareaElement } from './job-instruction-textarea';
import type { useJobInstructionItemEditing } from './use-job-instruction-item-editing';
import type { RenderedInstructionItem } from './use-job-instruction-item-list';

function getActorName(actor: JobInstructionItemWithDetails['creator'] | null | undefined): string {
  if (!actor) return 'Unbekannt';

  const fullName = [actor.firstName, actor.lastName].filter(Boolean).join(' ').trim();
  return fullName || actor.email || 'Unbekannt';
}

export function instructionHistory(item: JobInstructionItemWithDetails) {
  return (
    <span className="flex min-w-0 flex-1 basis-48 flex-wrap gap-x-3">
      <span>{`Erstellt von ${getActorName(item.creator)} · ${formatBerlinDateTime(item.createdAt)}`}</span>
      {item.lastStatusChangedAt && (
        <span>
          {`Zuletzt ${item.isCompleted ? 'erledigt' : 'offen'} von ${getActorName(item.lastStatusChangedByProfile)} · ${formatBerlinDateTime(item.lastStatusChangedAt)}`}
        </span>
      )}
    </span>
  );
}

type JobInstructionItemRowProps = {
  item: RenderedInstructionItem;
  items: RenderedInstructionItem[];
  isAdminOrManager: boolean;
  readOnly: boolean;
  isBusy: (id: string) => boolean;
  editing: ReturnType<typeof useJobInstructionItemEditing>;
  rowActions: JobInstructionRowActions;
  focusDraft: () => void;
  setDetailsItem: (item: JobInstructionItemWithDetails) => void;
};

export function JobInstructionItemRow({
  item,
  items,
  isAdminOrManager,
  readOnly,
  isBusy,
  editing,
  rowActions,
  focusDraft,
  setDetailsItem,
}: JobInstructionItemRowProps) {
  const isRowBusy = isBusy(item.id);
  const history = useContext(FieldHistorySlot) === undefined && instructionHistory(item);

  return (
    <ChecklistRow
      data-testid="job-instruction-item"
      data-row-id={item.id}
      {...unconfirmedMarker(item.isOptimistic)}
      tick={{
        label: item.content,
        checked: item.isCompleted,
        pending: isRowBusy,
        readOnly,
        onTick: () => void rowActions.handleToggleItem(item),
      }}
      editor={
        isAdminOrManager && <JobInstructionItemEditor item={item} editing={editing} focusDraft={focusDraft} />
      }
    >
      {jobInstructionItemDetails({ item })}
      {isAdminOrManager ? (
        <span className="flex flex-wrap items-end gap-x-3">
          {history}
          <JobInstructionItemRowButtons
            item={item}
            itemIndex={items.findIndex((currentItem) => currentItem.id === item.id)}
            itemCount={items.length}
            isRowBusy={isRowBusy}
            rowActions={rowActions}
            setDetailsItem={setDetailsItem}
          />
        </span>
      ) : (
        history
      )}
    </ChecklistRow>
  );
}

function JobInstructionItemEditor({
  item,
  editing,
  focusDraft,
}: Pick<JobInstructionItemRowProps, 'item' | 'editing' | 'focusDraft'>) {
  const { editingValues, setEditingValues, itemTextareaRefs, handleSaveExistingItem } = editing;
  const editingValue = editingValues[item.id] ?? item.content;
  return (
    <Textarea
      ref={(element) => {
        if (!element) {
          itemTextareaRefs.current.delete(item.id);
          return;
        }

        itemTextareaRefs.current.set(item.id, element);
        resizeTextareaElement(element);
      }}
      value={editingValue}
      onChange={(event) => {
        resizeTextareaElement(event.currentTarget);
        setEditingValues((current) => ({
          ...current,
          [item.id]: event.target.value,
        }));
      }}
      onBlur={() => {
        void handleSaveExistingItem(item);
      }}
      onKeyDown={async (event) => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;

        event.preventDefault();
        if (event.shiftKey) return;
        const field = event.currentTarget;
        const didSave = await handleSaveExistingItem(item);
        // Whoever went on to another field meanwhile keeps it.
        if (didSave && document.activeElement === field) {
          focusDraft();
        }
      }}
      aria-label="Schritt bearbeiten"
      className={cn(INSTRUCTION_TEXTAREA_CLASS, item.isCompleted && 'text-muted-foreground')}
    />
  );
}

/** Notes, group, kind, requirement, prerequisites and expected evidence of one row; a plain step has none. */
function jobInstructionItemDetails({ item }: Pick<JobInstructionItemRowProps, 'item'>) {
  const isPlain =
    !item.groupLabel &&
    item.requirementState === 'required' &&
    item.predecessors.length === 0 &&
    item.evidenceRequirements.length === 0;
  return (
    <>
      {item.notes && <span className="whitespace-pre-wrap">{item.notes}</span>}
      {!isPlain && (
        <span>
          {[
            item.groupLabel,
            item.itemKind === 'task' ? 'Aufgabe' : 'Checkliste',
            item.requirementState === 'optional' ? 'Optional' : 'Erforderlich',
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      )}
      {item.predecessors.length > 0 && (
        <span>Voraussetzung: {item.predecessors.map((entry) => entry.content).join(', ')}</span>
      )}
      {item.evidenceRequirements.map((evidence) => (
        <span key={evidence.id}>
          {evidence.fulfillment ? 'Nachweis erfüllt' : 'Nachweis erwartet'}: {evidence.description}
        </span>
      ))}
    </>
  );
}

type JobInstructionItemRowButtonsProps = Pick<
  JobInstructionItemRowProps,
  'item' | 'rowActions' | 'setDetailsItem'
> & {
  itemIndex: number;
  itemCount: number;
  isRowBusy: boolean;
};

function JobInstructionItemRowButtons({
  item,
  itemIndex,
  itemCount,
  isRowBusy,
  rowActions,
  setDetailsItem,
}: JobInstructionItemRowButtonsProps) {
  const { handleMoveItem, handleDeleteItem, isReorderingDisabled } = rowActions;

  return (
    <span className="-my-1.5 ml-auto flex shrink-0 gap-0.5">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        label="Schrittdetails bearbeiten"
        className="text-muted-foreground"
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => setDetailsItem(item)}
        onPointerEnter={lazyInstructionItemDetailsDialog.preload}
        onFocus={lazyInstructionItemDetailsDialog.preload}
      >
        <SlidersHorizontal className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        label="Schritt nach oben verschieben"
        className="text-muted-foreground"
        onClick={() => handleMoveItem(item.id, -1)}
        disabled={itemIndex <= 0 || isReorderingDisabled}
      >
        <ArrowUp className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        label="Schritt nach unten verschieben"
        className="text-muted-foreground"
        onClick={() => handleMoveItem(item.id, 1)}
        disabled={itemIndex === itemCount - 1 || isReorderingDisabled}
      >
        <ArrowDown className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        label="Schritt löschen"
        className="text-muted-foreground hover:text-destructive"
        onClick={() => handleDeleteItem(item)}
        disabled={isRowBusy || item.completionVersion > 0}
      >
        <Trash2 className="size-3.5" />
      </Button>
    </span>
  );
}
