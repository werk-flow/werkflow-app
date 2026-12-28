'use client';

import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import {
  removeKeptActions,
  removeUnreadableKeptActions,
  setAsideUnreadableKeptAction,
  stopFor,
  takeInKeptClockActions,
  unreadableKeptActions,
  untilOwnCallAnswers,
  waitingKept,
  type DeferredTakeIn,
  type SetAsideOutcome,
  type KeptClockAction,
  type KeptTakeIn,
} from './kept-clock-actions';
import {
  clockDeviceView,
  outboxIsOnlyNotes,
  withUnreadable,
  type ClockDeviceView,
  type RemovalReason,
  type TimeEventCapture,
} from '@werkflow/domain/time-outbox';
import { captureTimeEvent, removeTimeEvents } from './time-outbox';
import { sendTimeOutbox } from './time-outbox-send';
import type { OutboxHolder } from '@werkflow/domain/time-outbox-record';
import { readTimeOutbox, readWholeTimeOutbox } from './time-outbox-store';
import { TODAY_WIPE_KEY, sharedWipeGeneration } from './today-wipe';
import { markUnsentWork, untilNetworkReturns } from './sync-runner';
import { KEPT_CLOCK_ACTION_PREFIX, UNSENT_MARK_PREFIX, keepClockAction } from './unsent-mark';
import type { UnsentScope, UnsentSource } from './unsent-work';

// This tab's hold on the time outbox: whose unsent events it shows and sends.
// The holder comes from the page the server rendered for the signed-in person
// and the active organization. A sign-out or organization switch in another
// tab ends it (the wipe signal of today-wipe.ts): this tab then captures and
// sends nothing more until it loads again, because its page no longer says
// who is signed in. Before every send the browser's session must still be the
// holder's (time-outbox-send.ts).

/** Changes with every change to the outbox, so the other tabs of the origin read it again. */
const OUTBOX_CHANGED_KEY = 'werkflow:time-outbox-changed';
const TAKE_IN_LOCK = 'werkflow-kept-clock-actions';
const UNSENT_KIND = 'time';

/**
 * The one lock every chain shared before each had its own. A tab open across a deployment still
 * sends and deletes under it alone, so this version holds it too, shared: an older tab's send or
 * deletion then never overlaps one of this version, and this version's chains never wait on each other.
 */
const EARLIER_SEND_LOCK = 'werkflow-time-outbox';

/**
 * Runs `work` on the holder's chain: its sends and the deletions of its events take turns across the
 * origin's tabs. Another person's or organization's chain never waits for it.
 */
function onChain<T>({ userId, organizationId }: OutboxHolder, work: () => Promise<T>): Promise<T> {
  return exclusively(`werkflow-time-outbox:${userId}:${organizationId}`, async (): Promise<T> => {
    if (typeof navigator.locks?.request !== 'function') return work();
    return await navigator.locks.request(EARLIER_SEND_LOCK, { mode: 'shared' }, work);
  });
}

/** Hears what the outbox holds for this tab's holder; `holdEnded` when another tab's wipe ended the hold. */
export type ViewListener = (view: ClockDeviceView | null, holdEnded?: boolean) => void;

let holder: OutboxHolder | null = null;
let dropped = false;
const listeners = new Set<ViewListener>();

/** The person and organization this tab captures and sends for, or null after another tab's wipe. */
export function clockHolder(): OutboxHolder | null {
  return dropped ? null : holder;
}

/** What the outbox holds for this tab's holder, told to every listener. */
async function publish(): Promise<void> {
  const current = clockHolder();
  // A hold another tab's wipe ended was told so once; it hears nothing after.
  if (!current) return;
  const view = withUnreadable(
    clockDeviceView(await readTimeOutbox(current), new Date()),
    unreadableKeptActions(current.userId),
  );
  // A wipe or another holder while the device read: this answer is the former holder's, never shown.
  if (clockHolder() !== current) return;
  for (const listener of listeners) listener(view);
}

/** Sets the start-up hint for time events before a kept action's key goes, and answers whether it is written. */
function markTimeHeld(): boolean {
  markUnsentWork(UNSENT_KIND, true);
  try {
    return localStorage.getItem(UNSENT_MARK_PREFIX + UNSENT_KIND) !== null;
  } catch {
    return false;
  }
}

/**
 * Tells this tab's listeners and the origin's other tabs that the outbox changed, and keeps the
 * start-up hint in step with it: set while the device holds any person's event.
 */
export async function outboxChanged(): Promise<void> {
  // Another person's record this version cannot read still holds the hint.
  const { events, othersUnreadable } = await readWholeTimeOutbox(clockHolder()?.userId);
  markUnsentWork(UNSENT_KIND, events.length + othersUnreadable > 0);
  try {
    localStorage.setItem(OUTBOX_CHANGED_KEY, String(Date.now()));
  } catch {
    // best-effort: another tab then shows the change with its next read.
  }
  await publish();
}

/** Ends this tab's hold after another tab's wipe, and tells every listener once. */
function endHold(): void {
  dropped = true;
  for (const listener of listeners) listener(null, true);
}

function onStorage(event: StorageEvent): void {
  // Another tab's wipe, or its `localStorage.clear()` (no key), which took the signal with it.
  if (event.key === TODAY_WIPE_KEY || event.key === null) return endHold();
  // eslint-disable-next-line no-restricted-syntax -- a failed read here is shown by the next action's own read; a storage event has no caller to tell
  if (event.key === OUTBOX_CHANGED_KEY) void publish().catch(() => undefined);
  // Another tab's page kept an action without signal: the next pass of this tab sends it too.
  // eslint-disable-next-line no-restricted-syntax -- as above; the action stays kept and the next start takes it in
  if (event.key?.startsWith(KEPT_CLOCK_ACTION_PREFIX)) void takeInAndSend().catch(() => undefined);
}

/** Takes in what other tabs kept and sends it: the tab that kept it may close before it sends. */
async function takeInAndSend(): Promise<void> {
  const { moved } = await takeInKept();
  if (moved > 0) await sendOwnTimeEvents();
}

/**
 * Moves the clock actions pages kept without signal into the outbox and shows them. One tab at a
 * time: a second tab that took in the same list after the first one already sent an event would
 * put that event back with the expectation of the page that kept it, not of the answer before it.
 */
export async function takeInKept(): Promise<Awaited<ReturnType<typeof takeInKeptClockActions>>> {
  const taken = await exclusively(TAKE_IN_LOCK, () => takeInKeptClockActions(markTimeHeld));
  if (taken.moved > 0) await outboxChanged();
  if (taken.deferred) lookAgainLater(taken.deferred);
  return taken;
}

/** The deferred looks this tab has scheduled, so each runs once. */
let recheckScheduled = false;
const locksAwaited = new Set<string>();

/**
 * Takes in again once a deferred online call can be judged: when its entry is old enough, or when
 * its page let go of the call's lock. Without this a page that closed mid-call would wait for the
 * next trigger, which may be the next app start.
 */
function lookAgainLater({ recheckAt, lock }: DeferredTakeIn): void {
  if (recheckAt !== null && !recheckScheduled) {
    recheckScheduled = true;
    setTimeout(
      () => {
        recheckScheduled = false;
        // eslint-disable-next-line no-restricted-syntax -- the action stays kept; the next trigger takes it in
        void takeInAndSend().catch(() => undefined);
      },
      Math.max(0, recheckAt - Date.now()),
    );
  }
  if (lock !== null && !locksAwaited.has(lock) && typeof navigator.locks?.request === 'function') {
    locksAwaited.add(lock);
    void navigator.locks
      .request(lock, async () => undefined)
      .then(() => {
        locksAwaited.delete(lock);
        return takeInAndSend();
      })
      .catch(() => locksAwaited.delete(lock));
  }
}

/** What a removal left in the outbox, and what kept the notes there although the person confirmed them. */
type ShownRemoval = { left: number; notesWaitFor: ReturnType<typeof waitingKept> };

/**
 * Deletes the events `operationIds` names once no send of the holder's chain is in flight: a send
 * that already left finishes first, so the server never records an event the person was told is
 * gone. A send of another chain holds nothing back.
 *
 * Notes leave only while nothing else of the holder waits kept: a tap kept behind notes is a note too,
 * and with the notes gone the next take-in would start a chain of it and send it. So a deletion that
 * names notes and a stop, as a question does that opened before the chain became notes, removes only
 * the stop. The take-in's lock is taken inside the chain's: nothing asks for a chain while it holds it.
 */
export async function removeShownTimeEvents(
  holder: OutboxHolder,
  operationIds: readonly string[],
  resume: LiveClockState | null,
  reason: RemovalReason,
  readAt: Date | null,
): Promise<ShownRemoval> {
  return onChain(holder, () =>
    exclusively(TAKE_IN_LOCK, async () => {
      let notesWaitFor: ShownRemoval['notesWaitFor'] = null;
      // Another tab writes its tap down without a lock, so this is asked as the notes would leave: a
      // tap written after it was made after the deletion.
      const { outbox } = await removeTimeEvents(holder, operationIds, resume, reason, readAt, (current) => {
        const namesNote =
          outboxIsOnlyNotes(current) &&
          current.events.some(({ operationId }) => operationIds.includes(operationId));
        if (reason === 'deleted' && namesNote) notesWaitFor = waitingKept(holder);
        return notesWaitFor !== null;
      });
      // A kept action this version cannot read is shown under its key; the person deletes it here too.
      // Only now: a stop the question named with the notes still held them above.
      if (reason === 'deleted') removeUnreadableKeptActions(operationIds);
      return { left: outbox.events.length, notesWaitFor };
    }),
  );
}

/**
 * Sets aside the unreadable kept action under `key` that this tab's holder was shown (decision record
 * 0010, "an unreadable clock record set aside"), then takes in and sends what it held back. Under the
 * take-in's lock, so no take-in reads the store while the record moves. Throws when the device
 * storage fails; the stop then stays.
 */
export async function setAsideShownStop(key: string): Promise<SetAsideOutcome> {
  const current = clockHolder();
  if (!current) return 'gone';
  const outcome = await exclusively(TAKE_IN_LOCK, () => setAsideUnreadableKeptAction(key, current.userId));
  if (outcome === 'set_aside') await takeInAndSend();
  await outboxChanged();
  return outcome;
}

/**
 * Keeps one clock action of the page without signal behind every action other tabs kept before it:
 * those are taken in first, under the same lock, so an earlier tap never ends up behind a later one.
 * When an online call is still open, the action joins the kept store behind it instead. Throws when
 * the device storage fails, or when the action may not be kept now (another tab's wipe or session end).
 */
export async function captureBehindKept(holder: OutboxHolder, capture: TimeEventCapture): Promise<void> {
  const taken = await exclusively(TAKE_IN_LOCK, async () => {
    const intake = await takeInKeptClockActions(markTimeHeld);
    // Behind an open call, or a stop that holds this person, a tap waits kept: it never passes them.
    if (!waitsBehind(intake, holder.userId)) await captureTimeEvent(holder, capture, { underSignal: true });
    return intake;
  });
  if (waitsBehind(taken, holder.userId)) {
    const { command, base, readAt, capturedAt, triedOnline, wipeGeneration } = capture;
    const kept = keepClockAction(
      {
        ...holder,
        ...command,
        base,
        readAt: readAt === null ? null : readAt.toISOString(),
        capturedAt: capturedAt.toISOString(),
        triedOnline,
      },
      wipeGeneration,
    );
    if (!kept) throw new Error('the clock action may not be kept now');
    if (taken.deferred) lookAgainLater(taken.deferred);
  }
  await outboxChanged();
}

/** Whether a new tap of `userId` waits kept behind what a take-in left: an open call, a stop that holds them, or their own held actions. */
function waitsBehind(taken: KeptTakeIn, userId: string): boolean {
  const { deferred } = taken;
  if (stopFor(taken, userId) !== null) return true;
  if (!deferred) return false;
  return (
    deferred.recheckAt !== null ||
    deferred.lock !== null ||
    deferred.actions.some((action) => action.userId === userId)
  );
}

/**
 * Makes `next` this tab's holder and tells `listener` what the outbox holds for it, now and after
 * every change. `pageSignal` is the wipe signal the page started under: a wipe another tab gave
 * before this tab listened ends the hold as one it hears later does. Returns the call that ends
 * the listening. Throws when the device storage fails.
 */
export async function holdClock(
  next: OutboxHolder,
  listener: ViewListener,
  pageSignal: string | null,
): Promise<() => void> {
  if (listeners.size === 0) window.addEventListener('storage', onStorage);
  holder = next;
  listeners.add(listener);
  if (sharedWipeGeneration() !== pageSignal) endHold();
  await takeInKept();
  await publish();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('storage', onStorage);
  };
}

/**
 * The person of the browser's session, or null when nobody is signed in. Throws when the session
 * cannot be read: whoever asks then knows nothing, and neither sends nor ends a session over it.
 */
async function readSession(): Promise<{ userId: string; token: string } | null> {
  const { data, error } = await createSupabaseBrowserClient().auth.getSession();
  if (error) throw error;
  return data.session ? { userId: data.session.user.id, token: data.session.access_token } : null;
}

async function sessionUserId(): Promise<string | null> {
  return (await readSession())?.userId ?? null;
}

/** The holders of each lock in this tab, for a browser without Web Locks: one after the other. */
const tabQueues = new Map<string, Promise<unknown>>();

/**
 * Runs `work` while no other holder of `lock` runs: across the origin's tabs with Web Locks, within
 * this tab without them. Across tabs without Web Locks the server still records each event once; a
 * deletion there can overlap another tab's send (decision 0010, the time outbox).
 */
async function exclusively<T>(lock: string, work: () => Promise<T>): Promise<T> {
  if (typeof navigator.locks?.request === 'function') return navigator.locks.request(lock, work);
  const turn = (tabQueues.get(lock) ?? Promise.resolve()).then(work, work);
  tabQueues.set(
    lock,
    turn.then(
      () => undefined,
      () => undefined,
    ),
  );
  return turn;
}

/**
 * The chains this tab sends: its holder's, or, on a page without one (a password reset, the
 * invite error, a tab whose hold another tab's wipe ended), the session person's in each of their
 * organizations. The server accepts only the active organization's; the others stay pending.
 */
async function holdersToSend(): Promise<OutboxHolder[]> {
  const current = clockHolder();
  if (current) return [current];
  const userId = await sessionUserId();
  if (!userId) return [];
  return (await ownOrganizations(userId)).map((organizationId) => ({ userId, organizationId }));
}

/** Sends the unsent events of this tab's holder, or of the session's person, as far as the server records them now. */
export async function sendOwnTimeEvents(): Promise<void> {
  const taken = await takeInKept();
  const hold = clockHolder();
  for (const holder of await holdersToSend())
    await onChain(holder, () =>
      sendTimeOutbox(holder, {
        fetch: (url, init) => fetch(url, { ...init, signal: untilNetworkReturns() }),
        now: () => new Date(),
        // Checked before every send: the hold and the session can change between two events.
        holdersToken: async () => {
          const session = clockHolder() === hold ? await readSession() : null;
          return session?.userId === holder.userId ? session.token : null;
        },
        stopAt: stopFor(taken, holder.userId),
      }),
    );
  await outboxChanged();
}

/** The person whose unsent events a sign-out or switch asks about: this tab's holder, else the session's. */
async function signedInUserId(): Promise<string | null> {
  return clockHolder()?.userId ?? (await sessionUserId());
}

async function ownOrganizations(userId: string): Promise<string[]> {
  const { events } = await readWholeTimeOutbox(userId);
  return [...new Set(events.filter((event) => event.userId === userId).map((event) => event.organizationId))];
}

/**
 * The holders whose events a flow asks about: the signed-in person's in every organization for a
 * sign-out, only this tab's holder for a switch, which leaves just the active organization. Without
 * a hold a switch asks as a sign-out does.
 */
async function holdersInScope(scope: UnsentScope = 'session'): Promise<OutboxHolder[]> {
  const current = clockHolder();
  if (scope === 'organization' && current) return [current];
  const userId = await signedInUserId();
  if (!userId) return [];
  return (await ownOrganizations(userId)).map((organizationId) => ({ userId, organizationId }));
}

/** The deferred actions a flow in `scope` asks about: the signed-in person's, and for a switch only this tab's organization's. */
async function deferredInScope(
  deferred: DeferredTakeIn | null,
  scope: UnsentScope,
): Promise<KeptClockAction[]> {
  if (!deferred) return [];
  const current = clockHolder();
  const userId = await signedInUserId();
  return deferred.actions.filter(
    (action) =>
      action.userId === userId &&
      (scope !== 'organization' || !current || action.organizationId === current.organizationId),
  );
}

/**
 * Deletes every shown action that still waits in the kept store, behind an open online call or a
 * stop. Each waits only for its own online call, never for another one: a call that reaches the
 * server first records its action, as the question said it might. A stop that appeared after the
 * question opened holds nothing back; it stays and is asked about anew.
 */
async function removeShownKeptActions(scope: UnsentScope, ids: readonly string[]): Promise<void> {
  const { deferred } = await takeInKept();
  const shown = (await deferredInScope(deferred, scope)).filter((action) => ids.includes(action.operationId));
  if (shown.length === 0) return;
  for (const action of shown) await untilOwnCallAnswers(action);
  // Under the take-in's lock: an action a take-in moved before is in the outbox, and the discard deletes it there.
  await exclusively(TAKE_IN_LOCK, async () => removeKeptActions(shown.map((action) => action.operationId)));
}

/**
 * The time events as unsent work (unsent-work.ts). Only the active organization's can be sent; a
 * sign-out still names and discards the person's events of every organization, because it ends them
 * all, and a switch only the organization it leaves.
 */
export const timeUnsentSource: UnsentSource = {
  name: UNSENT_KIND,
  async summarize(scope) {
    const { deferred } = await takeInKept();
    const ids: string[] = [];
    for (const holder of await holdersInScope(scope))
      ids.push(...(await readTimeOutbox(holder)).events.map((event) => event.operationId));
    // An online call still open, and what was kept behind it, are unsent too until the call answers.
    ids.push(...(await deferredInScope(deferred, scope ?? 'session')).map((action) => action.operationId));
    // A kept action this version cannot read, or one the person set aside, that may be the person's:
    // no session ends over it unasked.
    const records = unreadableKeptActions(await signedInUserId());
    const unreadable = records.filter((record) => !record.setAside).map(({ key }) => key);
    const setAside = records.filter((record) => record.setAside).map(({ key }) => key);
    return [
      { label: 'Stempelzeiten', count: ids.length, ids },
      {
        label: 'Stempelzeiten, die diese App-Version nicht lesen kann',
        count: unreadable.length,
        ids: unreadable,
      },
      { label: 'Beiseitegelegte Stempelzeiten', count: setAside.length, ids: setAside },
    ].filter((item) => item.count > 0);
  },
  flush: sendOwnTimeEvents,
  async discard(scope, ids) {
    // The shown stops and set-aside records go first: what the stops held can then be taken in and discarded with them.
    removeUnreadableKeptActions(ids);
    await removeShownKeptActions(scope, ids);
    // The session ends: no server state to go on from, and what stays is asked about again. Only a
    // chain that holds a shown event waits for its send in flight.
    for (const holder of await holdersInScope(scope))
      if ((await readTimeOutbox(holder)).events.some((event) => ids.includes(event.operationId)))
        await removeShownTimeEvents(holder, ids, null, 'deleted', null);
    await outboxChanged();
  },
};
