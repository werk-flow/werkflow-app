'use client';

import type { UnsentEventStatus } from '@werkflow/domain/time-outbox-status';

import { formatBerlinLocalDate, getLocalDayStart, isSameLocalDay } from '@werkflow/domain/berlin';
import { applyTransitionEcho } from '@/lib/time-tracking/clock-echo';
import type { LiveClockState, TimeActivitySelection } from '@/lib/time-tracking/types';
import { STORED_RECORD_VERSION } from './stored-clock-facts';
import { todayHolderKey } from './today-store';
import { mayKeepUnder } from './today-wipe';
import {
  changeTimeOutbox,
  type OutboxHolder,
  type StoredClock,
  type StoredTimeEvent,
  type TimeOutbox,
} from './time-outbox-store';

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

function waitedTooLong(event: StoredTimeEvent, now: Date): boolean {
  return now.getTime() - Date.parse(event.capturedAt) > UNSENT_TIME_EVENT_KEEP_MS;
}

function headStatus(head: StoredTimeEvent, now: Date): { status: UnsentEventStatus; code: string | null } {
  if (head.verdict?.outcome === 'rejected') return { status: 'failed', code: head.verdict.code };
  if (head.verdict?.code === 'correction_required') return { status: 'correction', code: head.verdict.code };
  if (head.verdict) return { status: 'conflict', code: head.verdict.code };
  return waitedTooLong(head, now) ? { status: 'failed', code: 'expired' } : { status: 'pending', code: null };
}

/** How many recorded operation ids the clock record remembers against a late second take-in. */
const RECORDED_IDS_KEPT = 50;

/** The clock on the Berlin day `at` falls on: a new day starts its totals at midnight. */
function onDayOf(state: LiveClockState, at: Date): LiveClockState {
  if (isSameLocalDay(new Date(state.fetchedAt), at)) return state;
  const midnight = getLocalDayStart(at).toISOString();
  return {
    ...state,
    todayMinutes: 0,
    workMinutes: 0,
    breakMinutes: 0,
    travelMinutes: 0,
    standbyMinutes: 0,
    uncountedStandbyMinutes: 0,
    calloutMinutes: 0,
    internalMinutes: 0,
    timelineSegments: [],
    statusStartedAt: state.isClockedIn ? midnight : state.statusStartedAt,
    fetchedAt: midnight,
  };
}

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
 * The view with the kept actions this version cannot read, each a stop at the time of its tap: an
 * event after it waits, and the clock shows the server's state. Its id is its key, so the person's
 * deletion removes exactly it. A record the person set aside stops nothing: it shows beside the chain.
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
  const events = [...(view?.events ?? []), ...stops].toSorted(
    (left, right) => Date.parse(left.capturedAt) - Date.parse(right.capturedAt),
  );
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
 * Whether the person may file a correction for a stopped chain (decision record 0010, "a late chain
 * of a session that still runs"). Not while its session runs on the server: the approved addition and
 * the later end of that session would count the time twice. Not for an unreadable stop, which holds
 * nothing to correct, nor for set-aside records alone, which form no chain. Not without the server's clock: the device cannot tell whether the session runs.
 */
export function correctionOffered(view: ClockDeviceView, confirmed: LiveClockState | null): boolean {
  const head = view.events[0];
  if (view.status !== 'stopped' || !head || head.status === 'unreadable' || !confirmed) return false;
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

/** The outbox with one captured clock action behind its chain, or null when it holds or recorded that action already. */
function outboxWithEvent(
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
  const { after, afterAt } = current.clock ?? {};
  const settledSinceRead =
    after && (!capture.readAt || !afterAt || Date.parse(afterAt) > capture.readAt.getTime());
  // Kept behind events the outbox has sent since the page read the server: it expects what the last of them left.
  if (settledSinceRead) return { clock: current.clock, events: [{ ...event, expected: after }] };
  return { clock: kept ?? current.clock, events: [event] };
}

/**
 * Puts one captured clock action into the holder's outbox. The first event of a chain stands on
 * `base` and expects the session and version the command names. A later event stands on the event
 * before it and learns its expectation from that event's answer; behind a stopped chain it waits
 * with it. An action the outbox already holds is kept once. Throws when the device storage fails,
 * a full disk included.
 */
export function captureTimeEvent(
  holder: OutboxHolder,
  capture: TimeEventCapture,
  /**
   * `underSignal`: the page itself captures, so the action is kept only while the wipe signal is the
   * one the page started with. A sign-out or switch in another tab then fails the capture instead.
   */
  { underSignal = false }: { underSignal?: boolean } = {},
): ReturnType<typeof changeTimeOutbox> {
  return changeTimeOutbox(holder, (current) => {
    if (underSignal && !mayKeepUnder(capture.wipeGeneration))
      throw new Error('another tab ended the session, or is ending it, since the page started');
    return outboxWithEvent(current, holder, capture);
  });
}

/** The server's answer to the first event of the chain, as far as the device acts on it. */
export type HeadAnswer =
  | {
      kind: 'recorded';
      state: { sessionId: string | null; segmentId: string | null; version: number | null };
    }
  | { kind: 'stopped'; verdict: NonNullable<StoredTimeEvent['verdict']> };

/** The outbox once the server answered its first event, or null when `operationId` is that event no more. */
function outboxAfterAnswer(
  current: TimeOutbox,
  holder: OutboxHolder,
  operationId: string,
  answer: HeadAnswer,
  at: Date,
): TimeOutbox | null {
  const [head, next, ...rest] = current.events;
  if (!head || head.operationId !== operationId) return null;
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

/**
 * Applies the server's answer to the chain's first event, if `operationId` still is that event:
 * another tab may have applied the same answer already. A recorded event leaves, the clock moves
 * on by it and the next event learns what it expects, all in one transaction. When it was the last
 * one, the clock keeps that expectation for an action a page kept meanwhile and the outbox takes in
 * later (`after`). A stopped event stays with the server's answer.
 */
export function settleFirstTimeEvent(
  holder: OutboxHolder,
  operationId: string,
  answer: HeadAnswer,
  /** When the device applied the answer: a page that read the server before it expects `after`. */
  at: Date,
): ReturnType<typeof changeTimeOutbox> {
  return changeTimeOutbox(holder, (current) => outboxAfterAnswer(current, holder, operationId, answer, at));
}

/** The outbox with its refused first event waiting again, or null when the server refused none. */
function outboxWithRetry(current: TimeOutbox): TimeOutbox | null {
  const [head, ...behind] = current.events;
  if (head?.verdict?.outcome !== 'rejected') return null;
  return { clock: current.clock, events: [{ ...head, verdict: null }, ...behind] };
}

/** Lets a refused first event be sent again, unchanged, after the person asked for it. */
export function retryFirstTimeEvent(holder: OutboxHolder): ReturnType<typeof changeTimeOutbox> {
  return changeTimeOutbox(holder, (current) => outboxWithRetry(current));
}

/**
 * The events one correction request covers: the chain's first session, through its end, on the
 * Berlin day it started. The correction form records one clock-in and one clock-out, so a later
 * session or day stays for its own request, and no break between two sessions is filed as work.
 */
export function correctionScope(view: ClockDeviceView): UnsentTimeEvent[] {
  const day = view.events[0] && formatBerlinLocalDate(view.events[0].capturedAt);
  const nextDay = view.events.findIndex((event) => formatBerlinLocalDate(event.capturedAt) !== day);
  const sameDay = nextDay === -1 ? view.events : view.events.slice(0, nextDay);
  const end = sameDay.findIndex((event) => event.action === 'end');
  return end === -1 ? sameDay : sameDay.slice(0, end + 1);
}

/** The outbox without the events `operationIds` names, or null when it holds none of them. */
function outboxWithoutEvents(
  current: TimeOutbox,
  holder: OutboxHolder,
  operationIds: readonly string[],
  resume: LiveClockState | null,
): TimeOutbox | null {
  const left = current.events.filter((event) => !operationIds.includes(event.operationId));
  if (left.length === current.events.length) return null;
  const [head, ...behind] = left;
  // No event stays, but the clock record keeps the recorded ids against a late copy of a sent action.
  if (!head) return { clock: current.clock && { ...current.clock, base: null }, events: [] };
  if (head.operationId === current.events[0]?.operationId) return { clock: current.clock, events: left };
  const wipeGeneration = current.clock?.wipeGeneration ?? 'unreadable';
  return {
    clock: resume
      ? { ...clockToKeep(holder, resume, wipeGeneration), recorded: current.clock?.recorded }
      : current.clock && { ...current.clock, base: null },
    events: [
      {
        ...head,
        expected: resume ? { sessionId: resume.sessionId, version: resume.sessionVersion } : NO_SESSION,
      },
      ...behind,
    ],
  };
}

/**
 * Deletes exactly the events `operationIds` names: the ones the person was shown when they chose to
 * delete them, or the ones the correction they filed covers. An event kept after the question stays.
 * When the chain's first event leaves, the new first event goes on from `resume`, the clock the
 * server confirmed; unknown, it expects no open session, and a wrong guess ends as a conflict.
 */
export function removeTimeEvents(
  holder: OutboxHolder,
  operationIds: readonly string[],
  resume: LiveClockState | null,
): ReturnType<typeof changeTimeOutbox> {
  return changeTimeOutbox(holder, (current) => outboxWithoutEvents(current, holder, operationIds, resume));
}
