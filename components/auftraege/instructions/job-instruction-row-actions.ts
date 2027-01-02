import type { useBusyIds } from '@/hooks/use-busy-id';
import {
  deleteJobInstructionItem,
  reorderJobInstructionItems,
  reorderProjectInstructionItems,
  toggleJobInstructionItemCompletion,
} from '@/lib/jobs/instruction-items-actions';
import type {
  InstructionListOwner,
  JobInstructionActor,
  JobInstructionItemWithDetails,
} from '@/lib/jobs/types';
import { ownWrites } from '@/lib/realtime/own-writes';
import { getJobInstructionErrorMessage, unconfirmedStep } from './job-instruction-errors';
import type { JobInstructionItemList, RenderedInstructionItem } from './use-job-instruction-item-list';

type JobInstructionRowActionsOptions = {
  owner: InstructionListOwner;
  currentUserActor: JobInstructionActor | null;
  itemList: JobInstructionItemList;
  busy: ReturnType<typeof useBusyIds>;
  showErrorBanner: (message: string) => void;
};

/** The row as shown while its completion toggle is pending. */
function optimisticallyToggled(
  item: JobInstructionItemWithDetails,
  currentUserActor: JobInstructionActor | null,
): RenderedInstructionItem {
  const optimisticTimestamp = new Date().toISOString();
  return {
    ...item,
    isCompleted: !item.isCompleted,
    lastStatusChangedAt: optimisticTimestamp,
    lastStatusChangedBy: currentUserActor?.userId ?? item.lastStatusChangedBy,
    lastStatusChangedByProfile: currentUserActor ?? item.lastStatusChangedByProfile,
    updatedAt: optimisticTimestamp,
    isTicking: true,
  };
}

/** The rows of now in the order before a refused move; a step added since stays at the end. */
function inPreviousOrder(
  currentItems: RenderedInstructionItem[],
  previousItems: RenderedInstructionItem[],
): RenderedInstructionItem[] {
  const previousIds = new Set(previousItems.map((item) => item.id));
  return [
    ...previousItems.flatMap(({ id, sortOrder }) =>
      currentItems.filter((item) => item.id === id).map((item) => ({ ...item, sortOrder })),
    ),
    ...currentItems.filter((item) => !previousIds.has(item.id)),
  ];
}

function reorderInstructionItemsFor(owner: InstructionListOwner, itemIds: string[]) {
  return owner.projectId !== undefined
    ? reorderProjectInstructionItems({ projectId: owner.projectId, itemIds })
    : reorderJobInstructionItems({ jobId: owner.jobId, itemIds });
}

/**
 * Toggle, delete and reorder for one render of the card: the handlers close
 * over the rows of that render, so the card builds them on every render.
 */
export function createJobInstructionRowActions({
  owner,
  currentUserActor,
  itemList,
  busy,
  showErrorBanner,
}: JobInstructionRowActionsOptions) {
  const { items, setItems, replaceItem, syncItemsFromServer } = itemList;
  const { run: runOnRow, isBusy, anyBusy } = busy;

  async function handleToggleItem(item: JobInstructionItemWithDetails) {
    if (isBusy(item.id)) return;
    replaceItem(optimisticallyToggled(item, currentUserActor));

    // Optimistic flip: roll back to the previous row and surface the error
    // when the server rejects or the call throws.
    let errorMessage: string | null = null;
    try {
      const toggle = { itemId: item.id, isCompleted: !item.isCompleted };
      const target = { table: 'job_instruction_items', id: item.id } as const;
      const result = await runOnRow(item.id, () =>
        ownWrites.track(toggleJobInstructionItemCompletion(toggle), target),
      );
      if (result.success) {
        replaceItem(result.item);
        return;
      }
      errorMessage = getJobInstructionErrorMessage(result.error);
    } catch {
      errorMessage = unconfirmedStep(
        item.content,
        item.isCompleted ? 'Entferne den Haken bei Bedarf erneut.' : 'Hake ihn bei Bedarf erneut ab.',
      );
    }

    replaceItem(item);
    showErrorBanner(errorMessage);
    await syncItemsFromServer();
  }

  async function handleDeleteItem(item: JobInstructionItemWithDetails) {
    try {
      const result = await runOnRow(item.id, () => deleteJobInstructionItem({ itemId: item.id }));
      if (!result.success) {
        showErrorBanner(getJobInstructionErrorMessage(result.error));
        // Somebody ticked the step meanwhile: the row then shows it.
        if (result.error === 'instruction_item_was_completed') await syncItemsFromServer();
        return;
      }
      setItems((currentItems) => currentItems.filter((entry) => entry.id !== item.id));
    } catch {
      showErrorBanner(unconfirmedStep(item.content, 'Lösche ihn bei Bedarf erneut.'));
    }
  }

  // A reorder sends the full id list, so it waits for any row mutation.
  const isReorderingDisabled = anyBusy || items.some((item) => item.isOptimistic);

  async function handleMoveItem(itemId: string, direction: -1 | 1) {
    if (isReorderingDisabled) return;

    const currentIndex = items.findIndex((item) => item.id === itemId);
    const nextIndex = currentIndex + direction;
    if (currentIndex < 0 || nextIndex < 0 || nextIndex >= items.length) return;

    const currentItem = items[currentIndex];
    const neighbourItem = items[nextIndex];
    if (!currentItem || !neighbourItem) return;

    const nextItems = [...items];
    nextItems[currentIndex] = neighbourItem;
    nextItems[nextIndex] = currentItem;

    setItems(nextItems.map((item, index) => ({ ...item, sortOrder: index })));
    let errorMessage: string | null = null;
    try {
      const itemIds = nextItems.map((item) => item.id);
      const result = await runOnRow(itemId, () => reorderInstructionItemsFor(owner, itemIds));
      if (result.success) {
        await syncItemsFromServer();
        return;
      }
      errorMessage = getJobInstructionErrorMessage(result.error);
    } catch {
      errorMessage = unconfirmedStep(currentItem.content, 'Verschiebe ihn bei Bedarf erneut.');
    }

    setItems((currentItems) => inPreviousOrder(currentItems, items));
    showErrorBanner(errorMessage);
    await syncItemsFromServer();
  }

  return { handleToggleItem, handleDeleteItem, handleMoveItem, isReorderingDisabled };
}

export type JobInstructionRowActions = ReturnType<typeof createJobInstructionRowActions>;
