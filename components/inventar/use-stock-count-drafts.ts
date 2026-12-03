'use client';

import { useRef, useState } from 'react';

import type { useBusyIds } from '@/hooks/use-busy-id';
import type { useSettleOnChange } from '@/hooks/use-settle-on-change';
import type { StockCountLine } from '@/lib/inventory/stock-count';
import { saveInventoryStockCountLine } from '@/lib/inventory/stock-count-actions';
import { parseBoundedDecimalInput } from '@/lib/ui/decimal';

const INVALID_QUANTITY = 'Bitte gib eine Menge ab 0 ein, z. B. 12,5.';

type Entries = Readonly<Record<string, string>>;

/** A typed quantity with the line, and its unit, the field showed when it was typed. */
type Draft = { readonly text: string; readonly unit: string; readonly line: StockCountLine };
type Drafts = Readonly<Record<string, Draft>>;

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

/** The drafts with a new text for `line`, keeping the unit and line of its first keystroke. */
function withDraft(drafts: Drafts, line: StockCountLine, text: string): Drafts {
  const first = drafts[line.itemId];
  return { ...drafts, [line.itemId]: { text, unit: first?.unit ?? line.unit, line: first?.line ?? line } };
}

/** The lines of drafts that `lines` no longer holds. */
function unlistedLines(drafts: Drafts, lines: readonly StockCountLine[]): StockCountLine[] {
  return Object.values(drafts)
    .map((draft) => draft.line)
    .filter((line) => !lines.some((listed) => listed.itemId === line.itemId));
}

/** The id of an article's count field. */
export function countInputId(itemId: string): string {
  return `stock-count-${itemId}`;
}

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
    /** The unit a draft was typed in, shown beside it even after the article's unit changed. */
    unitOf: (line: StockCountLine) => drafts[line.itemId]?.unit ?? line.unit,
    /** The lines of drafts the server no longer lists, so they can still be corrected or cleared. */
    unlisted: (lines: readonly StockCountLine[]) => unlistedLines(drafts, lines),
    errorOf: (itemId: string) => errors[itemId] ?? null,
    edit: (line: StockCountLine, text: string) => updateDrafts((current) => withDraft(current, line, text)),
    /** Drops an article's typed quantity that cannot be saved; a saved entry stays as it is. */
    discard: (itemId: string) => {
      updateDrafts((current) => withEntry(current, itemId, null));
      setError(itemId, null);
    },
    save,
    settleAll,
  };
}
