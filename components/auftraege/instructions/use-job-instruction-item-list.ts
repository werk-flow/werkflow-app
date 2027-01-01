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

/**
 * The page's list without going back behind the rows shown now. A page refresh that ran beside a list
 * read can carry steps from before it: a step the read showed newer, brought or dropped stays so.
 * `lastPageItems` and `readIds`, the steps of every list read so far, tell a step the page does not
 * know yet from one that is gone. Both timestamps are the database's text, which sorts by time.
 */
function withNewerSteps(
  pageItems: JobInstructionItemWithDetails[],
  lastPageItems: JobInstructionItemWithDetails[],
  readIds: ReadonlySet<string>,
  currentItems: RenderedInstructionItem[],
): JobInstructionItemWithDetails[] {
  const wasOnPage = new Set(lastPageItems.map((item) => item.id));
  const isOnPage = new Set(pageItems.map((item) => item.id));
  const shown = new Map(currentItems.map((item) => [item.id, item]));
  return [
    ...pageItems
      .filter((item) => shown.has(item.id) || !(wasOnPage.has(item.id) || readIds.has(item.id)))
      .map((item) => {
        const row = shown.get(item.id);
        return row && row.updatedAt > item.updatedAt ? row : item;
      }),
    ...currentItems.filter((row) => !row.isOptimistic && !wasOnPage.has(row.id) && !isOnPage.has(row.id)),
  ];
}

/** Whether the event is a change to a step of this list that is not the echo of an own tick. */
function isOthersStep(
  event: RealtimeChangeEvent,
  owner: InstructionListOwner,
  items: RenderedInstructionItem[],
  tickingIds: ReadonlySet<string>,
  isReadOpen: boolean,
): boolean {
  const { table, eventType, new: row, old } = event;
  // A deletion names no job, so only the shown steps tell whether it is one of this list. While a read
  // is open it may be a step which that read is about to bring.
  if (eventType === 'DELETE') {
    const isShown = !old?.id || items.some((item) => item.id === old.id);
    return table === 'job_instruction_items' && (isShown || isReadOpen);
  }
  const listOwner = owner.projectId !== undefined ? row?.project_id : row?.job_id;
  const isRunningTick = eventType === 'UPDATE' && typeof row?.id === 'string' && tickingIds.has(row.id);
  return (
    table === 'job_instruction_items' &&
    !isRunningTick &&
    !ownWrites.covers(event) &&
    (listOwner === undefined || listOwner === (owner.projectId ?? owner.jobId))
  );
}

/**
 * The rows with what a list read learned of a colleague's change, in the order shown now. A new step
 * by this person with the text of a running create is that create's row, so its answer brings it.
 */
function withOthersSteps(
  scope: string | null,
  userId: string | undefined,
  serverItems: JobInstructionItemWithDetails[],
  currentItems: RenderedInstructionItem[],
): RenderedInstructionItem[] {
  const shownIds = new Set(currentItems.map((row) => row.id));
  const creating = new Set(currentItems.filter((row) => row.isOptimistic).map((row) => row.content.trim()));
  const items = serverItems.filter(
    (item) => shownIds.has(item.id) || item.createdBy !== userId || !creating.has(item.content),
  );
  return inShownOrder(withUnsavedRows(scope, items, currentItems), currentItems);
}

/**
 * Reads the list for a colleague's change to a step. The route refresh for it renders the whole page,
 * and behind a running save it waits in Next's action queue. A catch-up without such a change reads
 * nothing, because the route refresh covers it. The route also brings a colleague's new order, and
 * what the reader's other tables change.
 */
function useOthersSteps(list: {
  isOthers: (event: RealtimeChangeEvent, isReadOpen: boolean) => boolean;
  readServerItems: (signal: AbortSignal) => Promise<JobInstructionItemWithDetails[] | null>;
  show: (serverItems: JobInstructionItemWithDetails[]) => void;
}): void {
  const { bfcacheId } = useRouter();
  /** How many changes arrived, and how many of them a list read has answered. */
  const changesRef = useRef({ arrived: 0, answered: 0 });
  useLiveView<true>({
    tables: LIST_TABLES,
    initialData: true,
    visitId: bfcacheId,
    eventFilter: (event) => {
      const changes = changesRef.current;
      const isOthers = list.isOthers(event, changes.arrived !== changes.answered);
      if (isOthers) changes.arrived += 1;
      return isOthers;
    },
    read: async ({ signal }) => {
      const { arrived, answered } = changesRef.current;
      if (arrived === answered) return { ok: true, data: true };
      const serverItems = await list.readServerItems(signal);
      // A result dropped while the user types leaves its changes to the read after it. A failed read
      // leaves them to the route refresh.
      const onCommit = () => {
        changesRef.current.answered = arrived;
        if (serverItems) list.show(serverItems);
      };
      return serverItems ? { ok: true, data: true, onCommit } : { ok: false, onCommit };
    },
  });
}

/** The rendered instruction rows and their reconciliation with the server. */
export function useJobInstructionItemList({
  owner,
  initialItems,
  refreshSignal,
}: JobInstructionItemListOptions) {
  const scope = useTickScope();
  const userId = useUserProfile().profile?.id;
  const [items, setRows] = useState<RenderedInstructionItem[]>(() => withSavedTicks(scope, initialItems));
  const rowChangesRef = useRef(0);
  const tickingIdsRef = useRef(new Set<string>());

  // A new server list replaces the rows during render, never in an effect. A
  // mount effect inside a hydrated Suspense boundary runs at idle priority;
  // its update starved behind a route transition, React rebased the later
  // copy on every render into a new array, and the page committed forever.
  const [renderedInitialItems, setRenderedInitialItems] = useState(initialItems);
  // The router never shows a page a later one has overtaken, so only the first page shown after a
  // live read can be older.
  const [isReadSincePage, setIsReadSincePage] = useState(false);
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(new Set());
  if (initialItems !== renderedInitialItems) {
    setRenderedInitialItems(initialItems);
    setIsReadSincePage(false);
    setRows((currentItems) => {
      const pageItems = isReadSincePage
        ? withNewerSteps(initialItems, renderedInitialItems, readIds, currentItems)
        : initialItems;
      return withUnsavedRows(scope, pageItems, currentItems);
    });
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

  useOthersSteps({
    isOthers: (event, isReadOpen) => isOthersStep(event, owner, items, tickingIdsRef.current, isReadOpen),
    readServerItems,
    show: (serverItems) => {
      setIsReadSincePage(true);
      setReadIds((ids) => new Set([...ids, ...serverItems.map((item) => item.id)]));
      setRows((currentItems) => withOthersSteps(scope, userId, serverItems, currentItems));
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
