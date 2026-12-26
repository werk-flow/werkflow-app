'use client';

import { useEffect, useRef, useState, type SetStateAction } from 'react';

import { readInBackground } from '@/lib/data/background-read-client';
import type { BackgroundReadInput } from '@/lib/data/background-reads';
import type { InstructionListOwner, JobInstructionItemWithDetails } from '@/lib/jobs/types';

export type RenderedInstructionItem = JobInstructionItemWithDetails & {
  isOptimistic?: boolean;
  /** Its tick is still being saved, so no list from the server knows it. */
  isTicking?: boolean;
};

type JobInstructionItemListOptions = {
  owner: InstructionListOwner;
  initialItems: JobInstructionItemWithDetails[];
  refreshSignal: number;
};

/** The server's list with what it cannot know yet: a tick still being saved and a create in flight. */
function withUnsavedRows(
  serverItems: JobInstructionItemWithDetails[],
  currentItems: RenderedInstructionItem[],
): RenderedInstructionItem[] {
  return [
    ...serverItems.map((item) => currentItems.find((row) => row.isTicking && row.id === item.id) ?? item),
    ...currentItems.filter((row) => row.isOptimistic),
  ];
}

/** The rendered instruction rows and their reconciliation with the server. */
export function useJobInstructionItemList({
  owner,
  initialItems,
  refreshSignal,
}: JobInstructionItemListOptions) {
  const [items, setRows] = useState<RenderedInstructionItem[]>(initialItems);
  const ownChangesRef = useRef(0);

  // A new server list replaces the rows during render, never in an effect. A
  // mount effect inside a hydrated Suspense boundary runs at idle priority;
  // its update starved behind a route transition, React rebased the later
  // copy on every render into a new array, and the page committed forever.
  const [renderedInitialItems, setRenderedInitialItems] = useState(initialItems);
  if (initialItems !== renderedInitialItems) {
    setRenderedInitialItems(initialItems);
    setRows((currentItems) => withUnsavedRows(initialItems, currentItems));
  }

  // The project detail route renders these rows into `initialItems`, so the
  // list reads them again only when its owner raises the refresh signal.
  const syncedSignalRef = useRef(refreshSignal);
  useEffect(() => {
    if (!owner.projectId || refreshSignal === syncedSignalRef.current) return;
    syncedSignalRef.current = refreshSignal;
    void syncItemsFromServer();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- syncItemsFromServer reads the current project; it runs once per raised refresh signal
  }, [owner.projectId, refreshSignal]);

  /** Never throws: a failed refresh keeps the rows, and the caller's own feedback still runs. */
  async function syncItemsFromServer(): Promise<void> {
    // A background read, so the refresh never queues behind the user's next save.
    const target: BackgroundReadInput<'instruction-items'> =
      owner.projectId !== undefined
        ? { targetType: 'project', targetId: owner.projectId }
        : { targetType: 'job', targetId: owner.jobId };
    const ownChanges = ownChangesRef.current;
    const result = await readInBackground('instruction-items', target);
    // A list read before the user's latest change is older than the rows. That change brings its own:
    // a saved one with the route in its answer, a refused one with the next read.
    if (!result.success || ownChanges !== ownChangesRef.current) return;
    setRows((currentItems) => withUnsavedRows(result.items, currentItems));
  }

  /** The user's own change to the rows. */
  function setItems(change: SetStateAction<RenderedInstructionItem[]>) {
    ownChangesRef.current += 1;
    setRows(change);
  }

  function replaceItem(nextItem: RenderedInstructionItem) {
    setItems((currentItems) => currentItems.map((item) => (item.id === nextItem.id ? nextItem : item)));
  }

  function appendItem(nextItem: JobInstructionItemWithDetails) {
    setItems((currentItems) => [...currentItems, nextItem]);
  }

  return { items, setItems, syncItemsFromServer, replaceItem, appendItem };
}

export type JobInstructionItemList = ReturnType<typeof useJobInstructionItemList>;
