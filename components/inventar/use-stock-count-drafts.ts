'use client';

import { useRef, useState } from 'react';

import type { useBusyIds } from '@/hooks/use-busy-id';
import type { useSettleOnChange } from '@/hooks/use-settle-on-change';
import type { StockCountLine } from '@/lib/inventory/stock-count';
import { saveInventoryStockCountLine } from '@/lib/inventory/stock-count-actions';
import { parseBoundedDecimalInput } from '@/lib/ui/decimal';

const INVALID_QUANTITY = 'Bitte gib eine Menge ab 0 ein, z. B. 12,5.';

/** The id of an article's count field. */
export function countInputId(itemId: string): string {
  return `stock-count-${itemId}`;
}

/**
 * The typed and not yet saved quantities of a count, with their errors. They
 * live above the rows, so a search that hides a row or the step to the review
 * keeps them. A save clears its draft only when the field still shows what it
 * saved; `settleAll` waits for running saves and saves what is left before
 * the review, answering the fields that still fail.
 */
export function useStockCountDrafts(
  countId: string,
  busy: ReturnType<typeof useBusyIds>,
  settle: ReturnType<typeof useSettleOnChange>,
  describeFailure: (code: string) => string,
) {
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  // The drafts as the last change left them, for a save that runs after an await.
  const draftsRef = useRef(drafts);
  function updateDrafts(
    change: (current: Readonly<Record<string, string>>) => Readonly<Record<string, string>>,
  ) {
    draftsRef.current = change(draftsRef.current);
    setDrafts(draftsRef.current);
  }
  const running = useRef(new Set<Promise<unknown>>());

  function setError(itemId: string, message: string | null) {
    setErrors((current) => {
      const next = { ...current };
      if (message === null) delete next[itemId];
      else next[itemId] = message;
      return next;
    });
  }

  function forget(itemId: string, text: string) {
    updateDrafts((current) => {
      if (current[itemId] !== text) return current;
      const next = { ...current };
      delete next[itemId];
      return next;
    });
  }

  /** Saves the line's draft; answers whether nothing is left to save. */
  async function save(line: StockCountLine): Promise<boolean> {
    const text = draftsRef.current[line.itemId];
    if (text === undefined) return true;
    const counted = parseBoundedDecimalInput(text, 3);
    if (counted === undefined) {
      setError(line.itemId, INVALID_QUANTITY);
      return false;
    }
    setError(line.itemId, null);
    if (counted === line.counted) {
      forget(line.itemId, text);
      return true;
    }
    const since = settle.markChange();
    const task = busy.run(line.itemId, async () => {
      const answer = await saveInventoryStockCountLine({ countId, itemId: line.itemId, counted }).catch(
        () => null,
      );
      if (answer?.success) await settle(since);
      return answer;
    });
    running.current.add(task);
    const result = await task.finally(() => running.current.delete(task));
    if (!result?.success) {
      setError(line.itemId, describeFailure(result?.error ?? ''));
      return false;
    }
    forget(line.itemId, text);
    return true;
  }

  /** Waits for running saves, then saves every draft; answers the count fields that still fail. */
  async function settleAll(lines: readonly StockCountLine[]): Promise<Record<string, string>> {
    await Promise.allSettled([...running.current]);
    const failed: Record<string, string> = {};
    for (const line of lines) {
      if (draftsRef.current[line.itemId] === undefined) continue;
      if (!(await save(line))) failed[countInputId(line.itemId)] = INVALID_QUANTITY;
    }
    return failed;
  }

  return {
    draftOf: (itemId: string) => drafts[itemId],
    errorOf: (itemId: string) => errors[itemId] ?? null,
    edit: (itemId: string, text: string) => updateDrafts((current) => ({ ...current, [itemId]: text })),
    save,
    settleAll,
  };
}
