'use client';

import { useEffect, useLayoutEffect, useRef, useState, type SetStateAction } from 'react';
import { useRouter } from 'next/navigation';

import { useOrganization } from '@/components/organization/organization-context';
import { useUserProfile } from '@/components/user/user-profile-context';
import { useLiveView } from '@/hooks/use-live-view';
import { readInBackground } from '@/lib/data/background-read-client';
import type { BackgroundReadInput } from '@/lib/data/background-reads';
import type { InstructionListOwner, JobInstructionItemWithDetails } from '@/lib/jobs/types';
import type { RealtimeChangeEvent } from '@/lib/realtime/events';
import { ownWrites } from '@/lib/realtime/own-writes';
import type { RealtimeTable } from '@/lib/realtime/tables';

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

/** Every published table the 'instruction-items' reader uses. */
const LIST_TABLES = [
  'job_instruction_items',
  'job_instruction_item_evidence_fulfillments',
  'jobs',
  'projects',
  'job_assignments',
  'organization_members',
  'employee_records',
  'profile_signals',
  'personnel_access_lifecycles',
  'personnel_onboarding_requirements',
] as const satisfies readonly RealtimeTable[];

/**
 * The rows this tab's saved ticks answered with. A tick renders no page, so a page kept from before
 * it, or a list read during it, still carries the step as it was. `completion_version` rises with
 * every change of a step's state, so a server row below the saved version is that older one. Only a
 * row the server sent for the same step is ever replaced. The rows outlive the page and a sign-out,
 * so they belong to one organization and person: only their lists read or add to them.
 */
let savedTicks = { scope: '', rows: new Map<string, JobInstructionItemWithDetails>() };

const ticksOf = (scope: string | null) => (savedTicks.scope === scope ? savedTicks.rows : null);

/** Whose ticks this list may show; null while the person is unknown. Drops the rows of anybody else. */
function useTickScope(): string | null {
  const { activeOrgId } = useOrganization();
  const userId = useUserProfile().profile?.id;
  const scope = activeOrgId && userId ? `${activeOrgId}:${userId}` : null;
  useLayoutEffect(() => {
    if (scope !== null && !ticksOf(scope)) savedTicks = { scope, rows: new Map() };
  }, [scope]);
  return scope;
}

function rememberTick(scope: string | null, item: JobInstructionItemWithDetails): void {
  const rows = ticksOf(scope);
  const known = rows?.get(item.id);
  if (!known || known.completionVersion < item.completionVersion) rows?.set(item.id, item);
}

function withSavedTicks(
  scope: string | null,
  serverItems: JobInstructionItemWithDetails[],
): JobInstructionItemWithDetails[] {
  const rows = ticksOf(scope);
  return serverItems.map((item) => {
    const saved = rows?.get(item.id);
    return saved && saved.completionVersion > item.completionVersion ? saved : item;
  });
}

/** The server's list with what it cannot know yet: a tick, saved or still running, and a create in flight. */
function withUnsavedRows(
  scope: string | null,
  serverItems: JobInstructionItemWithDetails[],
  currentItems: RenderedInstructionItem[],
): RenderedInstructionItem[] {
  return [
    ...withSavedTicks(scope, serverItems).map(
      (item) => currentItems.find((row) => row.isTicking && row.id === item.id) ?? item,
    ),
    ...currentItems.filter((row) => row.isOptimistic),
  ];
}

/** The rows in the order shown now, a new one at the end, so a move still being saved stays put. */
function inShownOrder(
  rows: RenderedInstructionItem[],
  currentItems: RenderedInstructionItem[],
): RenderedInstructionItem[] {
  const places = new Map(currentItems.map((item, index) => [item.id, index]));
  const placeOf = (item: RenderedInstructionItem) => places.get(item.id) ?? currentItems.length;
  return rows.toSorted((left, right) => placeOf(left) - placeOf(right));
}

/** Whether the event is a change to a step of this list that is not the echo of an own tick. */
function isOthersStep(
  event: RealtimeChangeEvent,
  owner: InstructionListOwner,
  tickingIds: ReadonlySet<string>,
): boolean {
  const { table, eventType, new: row } = event;
  const listOwner = owner.projectId !== undefined ? row?.project_id : row?.job_id;
  const isRunningTick = eventType === 'UPDATE' && typeof row?.id === 'string' && tickingIds.has(row.id);
  return (
    table === 'job_instruction_items' &&
    !isRunningTick &&
    !ownWrites.covers(event) &&
    (listOwner === undefined || listOwner === (owner.projectId ?? owner.jobId))
  );
}

/** The rendered instruction rows and their reconciliation with the server. */
export function useJobInstructionItemList({
  owner,
  initialItems,
  refreshSignal,
}: JobInstructionItemListOptions) {
  const scope = useTickScope();
  const { bfcacheId } = useRouter();
  const [items, setRows] = useState<RenderedInstructionItem[]>(() => withSavedTicks(scope, initialItems));
  const rowChangesRef = useRef(0);
  const tickingIdsRef = useRef(new Set<string>());

  // A new server list replaces the rows during render, never in an effect. A
  // mount effect inside a hydrated Suspense boundary runs at idle priority;
  // its update starved behind a route transition, React rebased the later
  // copy on every render into a new array, and the page committed forever.
  const [renderedInitialItems, setRenderedInitialItems] = useState(initialItems);
  if (initialItems !== renderedInitialItems) {
    setRenderedInitialItems(initialItems);
    setRows((currentItems) => withUnsavedRows(scope, initialItems, currentItems));
  }

  // The page's list is newer than a list read that is still open.
  useLayoutEffect(() => {
    rowChangesRef.current += 1;
  }, [initialItems]);

  // The project detail route renders these rows into `initialItems`, so the
  // list reads them again only when its owner raises the refresh signal.
  const syncedSignalRef = useRef(refreshSignal);
  useEffect(() => {
    if (!owner.projectId || refreshSignal === syncedSignalRef.current) return;
    syncedSignalRef.current = refreshSignal;
    void syncItemsFromServer();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- syncItemsFromServer reads the current project; it runs once per raised refresh signal
  }, [owner.projectId, refreshSignal]);

  /** The server's list, newer than the rows' latest change by the user or the page; null after a failed read. */
  async function readServerItems(signal?: AbortSignal): Promise<JobInstructionItemWithDetails[] | null> {
    // A background read, so the refresh never queues behind the user's next save.
    const target: BackgroundReadInput<'instruction-items'> =
      owner.projectId !== undefined
        ? { targetType: 'project', targetId: owner.projectId }
        : { targetType: 'job', targetId: owner.jobId };
    for (;;) {
      const rowChanges = rowChangesRef.current;
      const result = await readInBackground('instruction-items', target, signal);
      if (!result.success) return null;
      // A change made during the read makes its list older than the rows, so the list is read again.
      if (rowChanges !== rowChangesRef.current) continue;
      // A tick whose answer was lost is known from this read alone.
      for (const item of result.items) if (ticksOf(scope)?.has(item.id)) rememberTick(scope, item);
      return result.items;
    }
  }

  /** Never throws: a failed refresh keeps the rows, and the caller's own feedback still runs. */
  async function syncItemsFromServer(): Promise<void> {
    const serverItems = await readServerItems();
    if (serverItems) setRows((currentItems) => withUnsavedRows(scope, serverItems, currentItems));
  }

  // While a tick is being saved, the route refresh for a colleague's step waits behind it in Next's
  // action queue, so the list reads that step itself. Without a running tick the route refresh brings
  // the step, and this view reads nothing. The route also brings a colleague's new order, and what
  // the reader's other tables change.
  useLiveView<true>({
    tables: LIST_TABLES,
    initialData: true,
    visitId: bfcacheId,
    eventFilter: (event) => isOthersStep(event, owner, tickingIdsRef.current),
    read: async ({ signal }) => {
      if (tickingIdsRef.current.size === 0) return { ok: true, data: true };
      const serverItems = await readServerItems(signal);
      if (!serverItems) return { ok: false };
      return {
        ok: true,
        data: true,
        onCommit: () =>
          setRows((currentItems) =>
            inShownOrder(withUnsavedRows(scope, serverItems, currentItems), currentItems),
          ),
      };
    },
  });

  /** The user's own change to the rows, which a list read before it cannot know. */
  function setItems(change: SetStateAction<RenderedInstructionItem[]>) {
    rowChangesRef.current += 1;
    setRows(change);
  }

  function replaceItem(nextItem: RenderedInstructionItem) {
    const replace = (currentItems: RenderedInstructionItem[]) =>
      currentItems.map((item) => (item.id === nextItem.id ? nextItem : item));
    if (nextItem.isTicking) tickingIdsRef.current.add(nextItem.id);
    else if (tickingIdsRef.current.delete(nextItem.id)) rememberTick(scope, nextItem);
    else return setItems(replace);
    // A list read during a tick needs no second read: its row keeps the tick by its version.
    setRows(replace);
  }

  function appendItem(nextItem: JobInstructionItemWithDetails) {
    setItems((currentItems) => [...currentItems, nextItem]);
  }

  return { items, setItems, syncItemsFromServer, replaceItem, appendItem };
}

export type JobInstructionItemList = ReturnType<typeof useJobInstructionItemList>;
