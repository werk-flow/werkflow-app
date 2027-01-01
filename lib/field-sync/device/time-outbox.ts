'use client';

import type { LiveClockState } from '@werkflow/domain/clock-state';
import {
  outboxAfterAnswer,
  outboxWithEvent,
  outboxWithRetry,
  outboxWithoutEvents,
  type HeadAnswer,
  type RemovalReason,
  type TimeEventCapture,
} from '@werkflow/domain/time-outbox';
import type { OutboxHolder, TimeOutbox } from '@werkflow/domain/time-outbox-record';
import { changeTimeOutbox, readTimeOutboxState, stoppedForWrongClock } from './time-outbox-store';
import { keepTimeStop } from './time-stop';
import { mayKeepUnder } from './today-wipe';

// For the components only: both go once the UI overhaul is on `main` (werk-flow/werkflow-planning#692).
export {
  chainIsOnlyNotes,
  chainSessionRuns,
  clockDeviceView,
  correctionOffered,
  correctionScope,
  deletionScope,
} from '@werkflow/domain/time-outbox';
export type {
  ClockDeviceView,
  RemovalReason,
  SetAsideClockRecord,
  UnsentTimeEvent,
} from '@werkflow/domain/time-outbox';

// The changes of the time outbox on this phone: each runs one rule of @werkflow/domain/time-outbox in
// one transaction of time-outbox-store.ts.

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

/**
 * Applies the server's answer to the chain's first event, if `operationId` still is that event:
 * another tab may have applied the same answer already. A recorded event leaves, the clock moves
 * on by it and the next event learns what it expects, all in one transaction. When it was the last
 * one, the clock keeps that expectation for an action a page kept meanwhile and the outbox takes in
 * later (`after`). A stopped event stays with the server's answer.
 */
export async function settleFirstTimeEvent(
  holder: OutboxHolder,
  operationId: string,
  answer: HeadAnswer,
  /** When the device applied the answer: a page that read the server before it expects `after`. */
  at: Date,
): ReturnType<typeof changeTimeOutbox> {
  try {
    return await changeTimeOutbox(holder, (current) =>
      outboxAfterAnswer(current, holder, operationId, answer, at),
    );
  } catch (error) {
    if (answer.kind === 'recorded') throw error;
    if (!stoppedForWrongClock(holder, operationId)) keepTimeStop(holder, operationId, answer.verdict);
    return readTimeOutboxState(holder);
  }
}

/** Lets a refused first event be sent again, unchanged, after the person asked for it. */
export function retryFirstTimeEvent(holder: OutboxHolder): ReturnType<typeof changeTimeOutbox> {
  return changeTimeOutbox(holder, (current) => outboxWithRetry(current));
}

/**
 * Deletes exactly the events `operationIds` names: the ones the person was shown when they chose to
 * delete them, or the ones the correction they filed covers. An event kept after the question stays.
 * The new first event uses the chain's last answer if it came after the read behind `resume`
 * or there was no read (`readAt` is null).
 * `mustStay` is asked inside the transaction, at the moment the events would leave; true keeps them all.
 */
export function removeTimeEvents(
  holder: OutboxHolder,
  operationIds: readonly string[],
  resume: LiveClockState | null,
  reason: RemovalReason,
  readAt: Date | null,
  mustStay: (current: TimeOutbox) => boolean = () => false,
): ReturnType<typeof changeTimeOutbox> {
  return changeTimeOutbox(holder, (current) =>
    mustStay(current) ? null : outboxWithoutEvents(current, holder, operationIds, resume, reason, readAt),
  );
}
