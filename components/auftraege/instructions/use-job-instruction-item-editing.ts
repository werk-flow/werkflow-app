'use client';

import { useEffect, useRef, useState } from 'react';

import type { useBusyIds } from '@/hooks/use-busy-id';
import { updateJobInstructionItemContent } from '@/lib/jobs/instruction-items-actions';
import type { JobInstructionItemWithDetails } from '@/lib/jobs/types';
import { ERROR_MESSAGES, getJobInstructionErrorMessage, unconfirmedStep } from './job-instruction-errors';
import { resizeTextareaElement } from './job-instruction-textarea';
import type { JobInstructionItemList } from './use-job-instruction-item-list';

type JobInstructionItemEditingOptions = {
  itemList: JobInstructionItemList;
  runOnRow: ReturnType<typeof useBusyIds>['run'];
  isBusy: ReturnType<typeof useBusyIds>['isBusy'];
  showErrorBanner: (message: string) => void;
};

/** Unsaved text edits of existing rows; a row saves on blur or Enter. */
export function useJobInstructionItemEditing({
  itemList,
  runOnRow,
  isBusy,
  showErrorBanner,
}: JobInstructionItemEditingOptions) {
  const { items, replaceItem, syncItemsFromServer } = itemList;
  const [editingValues, setEditingValues] = useState<Record<string, string>>({});
  const itemTextareaRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const sending = useRef(new Map<string, string>());
  const waiting = useRef(new Map<string, string>());
  /** Steps whose last save failed or got no answer: their shown text may not be the stored one. */
  const unconfirmed = useRef(new Set<string>());

  useEffect(() => {
    for (const textarea of itemTextareaRefs.current.values()) {
      resizeTextareaElement(textarea);
    }
  }, [items, editingValues]);

  // A failed create can remove a row until its retry brings back the same id.
  useEffect(() => {
    for (const [id, content] of waiting.current) {
      if (isBusy(id) || sending.current.has(id)) continue;
      const item = items.find((row) => row.id === id);
      if (item) void saveText(item, content);
    }
  });

  function clearEditingValue(itemId: string, content: string) {
    setEditingValues((current) => {
      if (current[itemId] !== content) return current;
      const next = { ...current };
      delete next[itemId];
      return next;
    });
  }

  // Only blur and Enter submit a value. Typing again does not change what waits.
  async function handleSaveExistingItem(item: JobInstructionItemWithDetails): Promise<boolean> {
    const { id } = item;
    const content = editingValues[id];
    const busy = isBusy(id) || sending.current.has(id);
    if (content === undefined) return !busy && !waiting.current.has(id);
    if (!content.trim()) {
      clearEditingValue(id, content);
      showErrorBanner(ERROR_MESSAGES.content_required);
      return false;
    }
    if (busy) {
      if (sending.current.get(id) === content) waiting.current.delete(id);
      else waiting.current.set(id, content);
      return false;
    }
    return saveText(item, content);
  }

  // Never reject: blur ignores the result, and Enter moves focus only when the field is saved.
  async function saveText(item: JobInstructionItemWithDetails, content: string): Promise<boolean> {
    const { id } = item;
    waiting.current.delete(id);
    if (content === item.content && !unconfirmed.current.has(id)) {
      clearEditingValue(id, content);
      return true;
    }
    sending.current.set(id, content);
    unconfirmed.current.add(id);
    let errorMessage: string | null = null;
    try {
      const result = await runOnRow(id, () => updateJobInstructionItemContent({ itemId: id, content }));
      if (result.success) {
        unconfirmed.current.delete(id);
        replaceItem(result.item);
        return !waiting.current.has(id) && itemTextareaRefs.current.get(id)?.value === content;
      }
      errorMessage = getJobInstructionErrorMessage(result.error);
    } catch {
      errorMessage = unconfirmedStep(item.content, 'Bearbeite ihn bei Bedarf erneut.');
    } finally {
      sending.current.delete(id);
      if (!waiting.current.has(id)) clearEditingValue(id, content);
    }

    showErrorBanner(errorMessage);
    await syncItemsFromServer();
    return false;
  }

  return { editingValues, setEditingValues, itemTextareaRefs, handleSaveExistingItem };
}
