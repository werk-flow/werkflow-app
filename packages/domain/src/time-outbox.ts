import { formatBerlinLocalDate } from './berlin';
import { applyTransitionEcho } from './clock-echo';
import type { LiveClockState } from './clock-state';
import { onDayOf } from './kept-clock';
import {
  STORED_RECORD_VERSION,
  todayHolderKey,
  type OutboxHolder,
  type StoredClock,
  type StoredTimeEvent,
  type TimeOutbox,
} from './time-outbox-record';
import type { UnsentEventStatus } from './time-outbox-status';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';

// The rules of the time outbox (decision record 0010, the 2026-11-11
// amendment "the time outbox"). One person's unsent clock events in an
// organization form one chain: each event stands on the one before it, so
// they are sent in order, one at a time, and the chain stops at the first
// event the server does not accept. A stopped chain waits for the person; the
// device never rewrites an event to make the server accept it.

/**
 * How long an unsent time event counts as waiting for signal: the server's
 * recording deadline (owner queue OQ-4 of werk-flow/werkflow-planning#22).
 * After it the phone shows the event as not transferred, and the person may
 * delete it.
 */
const UNSENT_TIME_EVENT_KEEP_MS = 7 * 24 * 60 * 60 * 1000;

/** The clock call a phone can keep without signal; every other action needs the server's answer first. */
type OfflineClockCommand = {
  operationId: string;
  action: string;
  expectedSessionId: string | null;
  expectedVersion: number | null;
  selection: TimeActivitySelection | null;
};

export type UnsentTimeEvent = Pick<
  StoredTimeEvent,
  'operationId' | 'capturedAt' | 'action' | 'selection' | 'expected'
> & {
  status: UnsentEventStatus;
  /** The server's code for a stopped event, `expired` for one the device gave up waiting for. */
  code: string | null;
};

/** What the clock shows of one person's unsent events. */
export type ClockDeviceView = {
  /**
   * `stopped`: the first event needs the person's decision, and nothing behind it is sent.
   * `set_aside`: no event, only records the person set aside; they hold nothing back, so a tap is
   * kept or goes online as without them.
   */
  status: 'pending' | 'stopped' | 'set_aside';
  /** The clock with every unsent event applied; null for a stopped chain, where the server's state stands. */
  state: LiveClockState | null;
  /**
   * The server's segment that ran when the first unsent event was captured, as the kept clock knew
   * it; null when the phone did not know it.
   */
  chainSegmentId: string | null;
  events: UnsentTimeEvent[];
  /**
   * The records the person set aside (kept-clock-actions.ts), by key and tap time: shown beside the
   * chain, never part of it. A view of set-aside records alone is `set_aside` with no events:
   * the clock shows the server's state.
   */
  setAside: SetAsideClockRecord[];
};

/** A record the person set aside: its key, which its deletion and its copy for support name, and its tap time. */
export type SetAsideClockRecord = { key: string; capturedAt: string };

const NO_SESSION = { sessionId: null, version: null };

/** The server's code for an event of a device whose clock is wrong. */
export const DEVICE_CLOCK_WRONG = 'device_clock_wrong';

function waitedTooLong(event: StoredTimeEvent, now: Date): boolean {
  return now.getTime() - Date.parse(event.capturedAt) > UNSENT_TIME_EVENT_KEEP_MS;
}

function headStatus(head: StoredTimeEvent, now: Date): { status: UnsentEventStatus; code: string | null } {
  if (head.verdict?.outcome === 'rejected') return { status: 'failed', code: head.verdict.code };
  if (head.verdict?.code === 'correction_required' || head.verdict?.code === DEVICE_CLOCK_WRONG)
    return { status: 'correction', code: head.verdict.code };
  if (head.verdict) return { status: 'conflict', code: head.verdict.code };
  return waitedTooLong(head, now) ? { status: 'failed', code: 'expired' } : { status: 'pending', code: null };
}

/** How many recorded operation ids the clock record remembers against a late second take-in. */
const RECORDED_IDS_KEPT = 50;

/** The clock with one unsent event applied, at its captured time. */
function applyUnsentEvent(state: LiveClockState, event: StoredTimeEvent): LiveClockState {
  return applyTransitionEcho(
    onDayOf(state, new Date(event.capturedAt)),
    event.selection,
    {
      outcome: event.action === 'end' ? 'ended' : 'active',
      sessionId: state.sessionId,
      segmentId: null,
      version: state.sessionVersion,
      recoveryReason: null,
    },
    new Date(event.capturedAt),
  );
}

/** What the clock shows for an outbox, or null when it holds no event. */
export function clockDeviceView(outbox: TimeOutbox, now: Date): ClockDeviceView | null {
  const [head, ...behind] = outbox.events;
  if (!head) return null;
  const first = headStatus(head, now);
  const stopped = first.status !== 'pending';
  const { clock } = outbox;
  return {
    status: stopped ? 'stopped' : 'pending',
    state: stopped || !clock?.base ? null : outbox.events.reduce(applyUnsentEvent, clock.base),
    chainSegmentId: clock?.base?.currentSegmentId ?? null,
    setAside: [],
    events: [
      { ...head, ...first },
      ...behind.map((event) => ({
        ...event,
        status: stopped ? ('held' as const) : ('pending' as const),
        code: null,
      })),
    ],
  };
}

/**
 * The view with the kept actions this version cannot read, each a stop: it stands in front of the first
 * event tapped at or after it, where the sender halts, and the clock shows the server's state. Notes
 * send nothing, so there every stop stands in front: the person settles the stops first
 * (`deletionScope`). The events keep their stored order, which is the order of the taps also when the
 * clock was set back. A stop's id is its key, so the person's deletion removes exactly it. A record the
 * person set aside stops nothing: it shows beside the chain.
 */
export function withUnreadable(
  view: ClockDeviceView | null,
  unreadable: readonly { key: string; capturedAt: string; setAside: boolean }[],
): ClockDeviceView | null {
  if (unreadable.length === 0) return view;
  const setAside = unreadable
    .filter((record) => record.setAside)
    .map(({ key, capturedAt }) => ({ key, capturedAt }));
  const stops: UnsentTimeEvent[] = unreadable
    .filter((record) => !record.setAside)
    .map(({ key, capturedAt }) => ({
      operationId: key,
      capturedAt,
      action: 'switch',
      selection: null,
      expected: null,
      status: 'unreadable',
      code: null,
    }));
  const chain = view?.events ?? [];
  const onlyNotes = view !== null && chainIsOnlyNotes(view);
  const placeOf = (stop: UnsentTimeEvent): number => {
    if (onlyNotes) return 0;
    const held = chain.findIndex((event) => Date.parse(event.capturedAt) >= Date.parse(stop.capturedAt));
    return held === -1 ? chain.length : held;
  };
  const places = stops.map(placeOf);
  const events = [...chain.keys(), chain.length].flatMap((place) => [
    ...stops.filter((_, index) => places[index] === place),
    ...chain.slice(place, place + 1),
  ]);
  const first = events.findIndex((event) => event.status !== 'pending');
  const marked = events.map((event, index) =>
    first !== -1 && index > first && event.status === 'pending'
      ? { ...event, status: 'held' as const }
      : event,
  );
  const head = marked[0];
  const stopped = head !== undefined && head.status !== 'pending';
  return {
    status: head === undefined ? 'set_aside' : stopped ? 'stopped' : 'pending',
    state: stopped ? null : (view?.state ?? null),
    chainSegmentId: view?.chainSegmentId ?? null,
    events: marked,
    setAside,
  };
}

/**
 * Whether the stopped chain belongs to a session the server still holds open: the session its first
 * event expects is the one `confirmed`, the server's clock, shows running.
 */
export function chainSessionRuns(view: ClockDeviceView, confirmed: LiveClockState | null): boolean {
  const sessionId = view.events[0]?.expected?.sessionId;
  return Boolean(sessionId && confirmed?.isClockedIn && confirmed.sessionId === sessionId);
}

/**
 * Whether the chain is only notes for the person (decision record 0010, "a time event of a device whose
 * clock is wrong is not recorded"): its first event was sent under a wrong clock, so no time in it is
 * certain, a tap kept behind it later included. Nothing is derived from a note's time, no correction
 * request covers a note, and the person deletes the notes together once they filed the right times. A
 * record this version cannot read is no event of the chain, so one in front of the notes changes nothing.
 */
export function chainIsOnlyNotes(view: ClockDeviceView): boolean {
  return view.events.find(({ status }) => status !== 'unreadable')?.code === DEVICE_CLOCK_WRONG;
}

/** `chainIsOnlyNotes` for the stored chain. */
export function outboxIsOnlyNotes({ events }: Pick<TimeOutbox, 'events'>): boolean {
  return events[0]?.verdict?.code === DEVICE_CLOCK_WRONG;
}

/** The chain as notes: nobody can tell whether the event that stood in front of it was a time of a wrong clock. */
export function outboxAsNotes({ clock, events: [head, ...behind] }: TimeOutbox): TimeOutbox {
  const verdict = { outcome: 'conflict' as const, code: DEVICE_CLOCK_WRONG };
  return { clock, events: head ? [{ ...head, verdict }, ...behind] : [] };
}

/**
 * Whether the person may file a correction for a stopped chain (decision record 0010, "a late chain
 * of a session that still runs"). Not while its session runs on the server: the approved addition and
 * the later end of that session would count the time twice. Not for an unreadable stop, which holds
 * nothing to correct, nor for set-aside records alone, which form no chain. Not without the server's clock: the device cannot tell whether the session runs.
 * Notes offer it only where the first session began on the phone: an addition would overlap one the server holds.
 */
export function correctionOffered(view: ClockDeviceView, confirmed: LiveClockState | null): boolean {
  const head = view.events[0];
  if (view.status !== 'stopped' || !head || head.status === 'unreadable' || !confirmed) return false;
  if (chainIsOnlyNotes(view) && head.action !== 'start') return false;
  return !chainSessionRuns(view, confirmed);
}

/** The clock a phone keeps: without job, customer and project names, which no unsent event needs. */
function clockToKeep(holder: OutboxHolder, base: LiveClockState, wipeGeneration: string): StoredClock {
  return {
    version: STORED_RECORD_VERSION,
    holder: todayHolderKey(holder),
    ...holder,
    base: { ...base, activeJobInfo: null, resumeJobInfo: null },
    wipeGeneration,
  };
}

/** Whether a phone can keep the action without signal: every other one needs the server's answer first. */
export function isOfflineClockAction(action: string): action is StoredTimeEvent['action'] {
  return action === 'start' || action === 'switch' || action === 'end';
}

/** One clock action as it was captured: when, on which confirmed clock, and under which wipe signal. */
export type TimeEventCapture = {
  command: OfflineClockCommand & { action: StoredTimeEvent['action'] };
  /** The clock the server last confirmed, as the page read it; null when the page holds none. */
  base: LiveClockState | null;
  /**
   * When the page read `base`. A first event expects what the person's chain left only when the
   * chain was settled after this read; otherwise it expects what the page read.
   */
  readAt: Date | null;
  capturedAt: Date;
  triedOnline: boolean;
  /** The wipe signal when the person acted (today-store.ts): the page without signal shows the clock only under the current one. */
  wipeGeneration: string;
};

/**
 * What the chain left on the server, where it was settled after a read of the server's clock from `readAt`;
 * null where that read is the fresher one.
 */
function leftSince(
  clock: Pick<StoredClock, 'after' | 'afterAt'> | null,
  readAt: Date | null,
): NonNullable<StoredClock['after']> | null {
  const { after, afterAt } = clock ?? {};
  if (!after || !readAt || !afterAt) return after ?? null;
  return Date.parse(afterAt) > readAt.getTime() ? after : null;
}

/** The outbox with one captured clock action behind its chain, or null when it holds or recorded that action already. */
export function outboxWithEvent(
  current: TimeOutbox,
  holder: OutboxHolder,
  capture: TimeEventCapture,
): TimeOutbox | null {
  const { command, base } = capture;
  if (current.events.some((kept) => kept.operationId === command.operationId)) return null;
  if (current.clock?.recorded?.includes(command.operationId)) return null;
  const last = current.events.at(-1);
  const event: StoredTimeEvent = {
    version: STORED_RECORD_VERSION,
    operationId: command.operationId,
    ...holder,
    sequence: (last?.sequence ?? 0) + 1,
    capturedAt: capture.capturedAt.toISOString(),
    action: command.action,
    selection: command.selection,
    expected: last ? null : { sessionId: command.expectedSessionId, version: command.expectedVersion },
    triedOnline: capture.triedOnline,
    verdict: null,
  };
  if (last) return { clock: current.clock, events: [...current.events, event] };
  // A fresher clock replaces the record, never the ids it remembers as recorded.
  const kept = base && {
    ...clockToKeep(holder, base, capture.wipeGeneration),
    recorded: current.clock?.recorded,
  };
  // After an offline restart the tap saw the kept clock. Only a settlement later than the tap can supersede it.
  const after =
    leftSince(current.clock, capture.readAt) ??
    leftSince(current.clock?.beforeRead ?? null, capture.readAt ?? capture.capturedAt);
  // Kept behind events the outbox has sent since the page read the server: it expects what the last of them left.
  if (after) return { clock: current.clock, events: [{ ...event, expected: after }] };
  return { clock: kept ?? current.clock, events: [event] };
}

/**
 * The outbox that remembers `confirmed`, a clock the server answered to a read from `readAt`, for a
 * start without signal. Null while events wait, which stand on the clock kept with them, and for a read
 * from before the last event was recorded.
 */
export function outboxWithClock(
  current: TimeOutbox,
  holder: OutboxHolder,
  confirmed: { state: LiveClockState; readAt: Date },
  wipeGeneration: string,
): TimeOutbox | null {
  const { clock } = current;
  if (current.events.length > 0) return null;
  if (clock?.afterAt && Date.parse(clock.afterAt) > confirmed.readAt.getTime()) return null;
  return {
    clock: {
      ...clockToKeep(holder, confirmed.state, wipeGeneration),
      recorded: clock?.recorded,
      beforeRead:
        clock?.after && clock.afterAt ? { after: clock.after, afterAt: clock.afterAt } : clock?.beforeRead,
    },
    events: [],
  };
}

/** The server's answer to the first event of the chain, as far as the device acts on it. */
export type HeadAnswer =
  | {
      kind: 'recorded';
      state: { sessionId: string | null; segmentId: string | null; version: number | null };
    }
  | { kind: 'stopped'; verdict: NonNullable<StoredTimeEvent['verdict']> };

/**
 * The outbox once the server answered its first event, or null when `operationId` is that event no more
 * or already a note, which a late answer to another tab's send never turns back into an event to send.
 */
export function outboxAfterAnswer(
  current: TimeOutbox,
  holder: OutboxHolder,
  operationId: string,
  answer: HeadAnswer,
  at: Date,
): TimeOutbox | null {
  const [head, next, ...rest] = current.events;
  if (!head || head.operationId !== operationId || outboxIsOnlyNotes(current)) return null;
  if (answer.kind === 'stopped')
    return {
      clock: current.clock,
      events: [{ ...head, verdict: answer.verdict }, ...current.events.slice(1)],
    };
  const { state } = answer;
  // After an end no session is open.
  const after = head.action === 'end' ? NO_SESSION : { sessionId: state.sessionId, version: state.version };
  const base =
    current.clock?.base &&
    applyTransitionEcho(
      onDayOf(current.clock.base, new Date(head.capturedAt)),
      head.selection,
      { outcome: head.action === 'end' ? 'ended' : 'active', ...state, recoveryReason: null },
      new Date(head.capturedAt),
    );
  return {
    clock: {
      version: STORED_RECORD_VERSION,
      holder: todayHolderKey(holder),
      ...holder,
      base: base ?? null,
      after,
      afterAt: at.toISOString(),
      recorded: [...(current.clock?.recorded ?? []), head.operationId].slice(-RECORDED_IDS_KEPT),
      wipeGeneration: current.clock?.wipeGeneration ?? 'unreadable',
    },
    events: next ? [{ ...next, expected: after }, ...rest] : [],
  };
}

/** The outbox with its refused first event waiting again, or null when the server refused none. */
export function outboxWithRetry(current: TimeOutbox): TimeOutbox | null {
  const [head, ...behind] = current.events;
  if (head?.verdict?.outcome !== 'rejected') return null;
  return { clock: current.clock, events: [{ ...head, verdict: null }, ...behind] };
}

/**
 * The events one correction request covers: the chain's first session, through its end or up to the
 * next start (two tabs can keep one each), on the Berlin day it started. The correction form records
 * one clock-in and one clock-out, so a later session or day stays for its own request, and no break
 * between two sessions is filed as work. Of a chain that is only notes a request covers none, and never
 * a record this version cannot read: the form showed no time of it.
 */
export function correctionScope(view: ClockDeviceView): UnsentTimeEvent[] {
  if (chainIsOnlyNotes(view)) return [];
  const events = view.events.filter(({ status }) => status !== 'unreadable');
  const day = events[0] && formatBerlinLocalDate(events[0].capturedAt);
  const nextDay = events.findIndex((event) => formatBerlinLocalDate(event.capturedAt) !== day);
  const sameDay = nextDay === -1 ? events : events.slice(0, nextDay);
  const nextStart = sameDay.findIndex((event, index) => index > 0 && event.action === 'start');
  const session = nextStart === -1 ? sameDay : sameDay.slice(0, nextStart);
  const end = session.findIndex((event) => event.action === 'end');
  return end === -1 ? session : session.slice(0, end + 1);
}

/**
 * The rows „Löschen“ asks about and deletes: the whole chain, but only the unreadable stops while they
 * stand in front of notes. A stop hides the taps kept behind it, and those are notes too: they join the
 * notes once the stops are gone, and the person then deletes all notes together.
 */
export function deletionScope(view: ClockDeviceView): UnsentTimeEvent[] {
  const stops = view.events.filter(({ status }) => status === 'unreadable');
  return stops.length > 0 && chainIsOnlyNotes(view) ? stops : view.events;
}

/** Why events leave the device: the person deleted them, or filed a correction request that covers them. */
export type RemovalReason = 'deleted' | 'filed';

/**
 * The outbox without the events `operationIds` names, or null when it holds none of them. A filed request
 * removes nothing from a chain that is only notes by now, whatever the chain was when its form opened.
 * What stays behind deleted notes stays a note: it was tapped behind them, so its time is no more certain.
 * The new head goes on from `resume` unless the chain settled after that read began (`readAt`).
 * Without a read, the chain's last answer stands.
 */
export function outboxWithoutEvents(
  current: TimeOutbox,
  holder: OutboxHolder,
  operationIds: readonly string[],
  resume: LiveClockState | null,
  reason: RemovalReason,
  readAt: Date | null,
  unreadableHeadRemoved = false,
): TimeOutbox | null {
  const onlyNotes = outboxIsOnlyNotes(current);
  if (reason === 'filed' && onlyNotes) return null;
  const left = current.events.filter((event) => !operationIds.includes(event.operationId));
  if (!unreadableHeadRemoved && left.length === current.events.length) return null;
  const [head, ...behind] = left;
  // No event stays, but the clock record keeps the recorded ids against a late copy of a sent action.
  if (!head) return { clock: current.clock && { ...current.clock, base: null }, events: [] };
  if (!unreadableHeadRemoved && head.operationId === current.events[0]?.operationId)
    return { clock: current.clock, events: left };
  const wipeGeneration = current.clock?.wipeGeneration ?? 'unreadable';
  const after = leftSince(current.clock, readAt);
  const resumed = resume ? { sessionId: resume.sessionId, version: resume.sessionVersion } : NO_SESSION;
  return {
    clock: after
      ? current.clock
      : resume
        ? { ...clockToKeep(holder, resume, wipeGeneration), recorded: current.clock?.recorded }
        : current.clock && { ...current.clock, base: null },
    events: [
      {
        ...head,
        verdict: onlyNotes ? (current.events[0]?.verdict ?? null) : head.verdict,
        expected: after ?? resumed,
      },
      ...behind,
    ],
  };
}
