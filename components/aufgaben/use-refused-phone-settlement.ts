'use client';

import { useMemo, useState } from 'react';
import { describeFailure } from '@werkflow/copy/action-messages';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { useServerAction } from '@/hooks/use-server-action';
import { attentionItemKey, type AttentionOverview, type AttentionTask } from '@/lib/attention/types';
import { settleRefusedPhoneWork } from '@/lib/field-sync/refusal-actions';

export type RefusedPhoneTask = Extract<AttentionTask, { sourceType: 'field_sync_refusal' }>;

/** How a refused phone operation leaves Aufgaben, and why one came back. */
export type RefusedPhoneSettlement = {
  settle: (task: RefusedPhoneTask) => Promise<void>;
  /** Why the last try on an entry failed, by its id. */
  failures: ReadonlyMap<string, string>;
};

const FAILURE_MESSAGES = { not_found: 'Diesen Eintrag gibt es nicht mehr.' };
const NOT_SETTLED =
  'Der Eintrag konnte nicht als erledigt markiert werden. Versuche es in einem Moment erneut.';

const NO_TASKS: AttentionTask[] = [];

/**
 * The overview without the refused phone work the office just settled: the
 * entry leaves in the first frame, a failed write brings it back with its
 * sentence, and the next read of the list confirms either.
 */
export function useRefusedPhoneSettlement(
  loaded: AttentionOverview | null,
  view: { invalidate: () => void; refresh: () => Promise<void> },
): { overview: AttentionOverview | null; settlement: RefusedPhoneSettlement } {
  const [failures, setFailures] = useState<ReadonlyMap<string, string>>(() => new Map());
  const { items, remove, revert, settle } = useOptimisticList({
    items: loaded?.tasks ?? NO_TASKS,
    getId: attentionItemKey,
    placement: { strategy: 'no-inserts' },
  });
  const { run } = useServerAction(settleRefusedPhoneWork);
  const overview = useMemo(
    () => loaded && { ...loaded, tasks: items.map((entry) => entry.item) },
    [loaded, items],
  );

  async function settleTask(task: RefusedPhoneTask): Promise<void> {
    const key = attentionItemKey(task);
    setFailures((current) => new Map([...current].filter(([id]) => id !== task.sourceId)));
    view.invalidate();
    remove(key);
    const result = await run(task.sourceId).catch(() => ({
      success: false as const,
      error: 'unexpected_error',
    }));
    if (result.success) settle(key);
    else
      revert(key, describeFailure(result, FAILURE_MESSAGES, NOT_SETTLED), (message) =>
        setFailures((current) => new Map(current).set(task.sourceId, message)),
      );
    await view.refresh();
  }

  return { overview, settlement: { settle: settleTask, failures } };
}
