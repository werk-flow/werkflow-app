'use client';

import { useRef, useState } from 'react';

import type { useBusyIds } from '@/hooks/use-busy-id';
import type { useSettleOnChange } from '@/hooks/use-settle-on-change';
import type { StockCountLine } from '@/lib/inventory/stock-count';
import { saveInventoryStockCountLine } from '@/lib/inventory/stock-count-actions';
import { parseBoundedDecimalInput } from '@/lib/ui/decimal';

const INVALID_QUANTITY = 'Bitte gib eine Menge ab 0 ein, z. B. 12,5.';

type Entries = Readonly<Record<string, string>>;

/** The entries with `itemId` set to `value`, or without it for null. */
function withEntry<Value>(
  entries: Readonly<Record<string, Value>>,
  itemId: string,
  value: Value | null,
): Readonly<Record<string, Value>> {
  const next = { ...entries };
  if (value === null) delete next[itemId];
  else next[itemId] = value;
  return next;
}

/** The id of an article's count field. */
export function countInputId(itemId: string): string {
  return `stock-count-${itemId}`;
}

/** A typed quantity with the unit the field showed when it was typed. */
type Draft = { readonly text: string; readonly unit: string };
type Drafts = Readonly<Record<string, Draft>>;

/**
 * The typed and not yet saved quantities of a count, with their errors. They
 * live above the rows, so a search that hides a row, a row the server no
 * longer lists, or the step to the review keeps them. Each draft keeps the
 * unit it was typed in, so a unit changed since is refused, never relabelled.
 * A save clears its draft only when the field still shows what it saved;
 * `settleAll` waits for running saves and saves every draft before the
 * review, answering the fields that still fail.
 */
export function useStockCountDrafts(
  countId: string,
  busy: ReturnType<typeof useBusyIds>,
  settle: ReturnType<typeof useSettleOnChange>,
  describeFailure: (code: string) => string,
) {
  const [drafts, setDrafts] = useState<Drafts>({});
  const [errors, setErrors] = useState<Entries>({});
  // The drafts as the last change left them, for a save that runs after an await.
  const draftsRef = useRef(drafts);
  function updateDrafts(change: (current: Drafts) => Drafts) {
    draftsRef.current = change(draftsRef.current);
    setDrafts(draftsRef.current);
  }
  const running = useRef(new Set<Promise<unknown>>());
  const queues = useRef(new Map<string, Promise<boolean>>());

  function setError(itemId: string, message: string | null) {
    setErrors((current) => withEntry(current, itemId, message));
  }

  function forget(itemId: string, draft: Draft) {
    updateDrafts((current) => (current[itemId] === draft ? withEntry(current, itemId, null) : current));
  }

  /**
   * Saves an article's draft; answers whether nothing is left to save. Saves
   * of one article run in turn, so a later entry, a cleared field too, always
   * lands last.
   */
  function save(itemId: string): Promise<boolean> {
    const previous = queues.current.get(itemId) ?? Promise.resolve(true);
    const next = previous.then(() => saveNow(itemId));
    queues.current.set(itemId, next);
    running.current.add(next);
    return next.finally(() => running.current.delete(next));
  }

  async function saveNow(itemId: string): Promise<boolean> {
    const draft = draftsRef.current[itemId];
    if (draft === undefined) return true;
    const counted = parseBoundedDecimalInput(draft.text, 3);
    if (counted === undefined) {
      setError(itemId, INVALID_QUANTITY);
      return false;
    }
    setError(itemId, null);
    const since = settle.markChange();
    const result = await busy.run(itemId, async () => {
      const answer = await saveInventoryStockCountLine({ countId, itemId, counted, unit: draft.unit }).catch(
        () => null,
      );
      if (answer?.success) await settle(since);
      return answer;
    });
    if (!result?.success) {
      setError(itemId, describeFailure(result?.error ?? ''));
      return false;
    }
    forget(itemId, draft);
    return true;
  }

  /** Waits for running saves, then saves every draft; answers the count fields that still fail. */
  async function settleAll(): Promise<Record<string, string>> {
    await Promise.allSettled([...running.current]);
    const failed: Record<string, string> = {};
    for (const itemId of Object.keys(draftsRef.current)) {
      if (!(await save(itemId))) failed[countInputId(itemId)] = INVALID_QUANTITY;
    }
    return failed;
  }

  return {
    draftOf: (itemId: string) => drafts[itemId]?.text,
    errorOf: (itemId: string) => errors[itemId] ?? null,
    edit: (line: StockCountLine, text: string) =>
      updateDrafts((current) => ({
        ...current,
        [line.itemId]: { text, unit: current[line.itemId]?.unit ?? line.unit },
      })),
    save,
    settleAll,
  };
}
