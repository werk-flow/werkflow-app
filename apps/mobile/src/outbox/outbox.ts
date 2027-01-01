import { ownerOf } from '@/operations/passes';
import { FIELD_SYNC_OPERATIONS_PATH } from '@werkflow/contracts/operations';
import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';
import { z } from '@werkflow/contracts/zod';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { outboxAfterAnswer, outboxWithEvent } from '@werkflow/domain/time-outbox';
import type { TimeEventResponse } from '@werkflow/domain/time-outbox-answer';
import type { StoredTimeEvent } from '@werkflow/domain/time-outbox-record';
import { sendTimeChain, timeEventEnvelope } from '@werkflow/domain/time-outbox-send';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import type { OutboxStore } from '@/outbox/outbox-store';
import type { AppSession, Binding } from '@/session/session';
import type { Owner } from '@/store/day-store';

/** The clock as the screen showed it when the person tapped, and when the phone asked the server for it. */
export type SeenClock = { state: LiveClockState; readAt: Date | null } | null;

/** One tap on the clock. Its id and time belong to the press: saving it again never makes a second event. */
export type ClockTap = {
  readonly owner: Owner;
  readonly operationId: string;
  readonly capturedAt: Date;
  readonly action: StoredTimeEvent['action'];
  readonly selection: TimeActivitySelection | null;
  readonly seen: SeenClock;
};

/** `on_device` says that the phone holds the tap, not that the server has it: only the server's answer takes the row away. */
export type SaveResult = 'on_device' | 'not_saved';

/** The stored clock names the browser's wipe signal. The phone has none, and no reader here compares it. */
export const NO_WIPE_SIGNAL = 'phone';

const resultCodes = z.object({ results: z.array(z.object({ code: z.string() })) });

/**
 * The clock's taps on their way to the server (decision 0010, "The time outbox"): each is on the phone
 * before any call, and one pass at a time sends them in their order.
 */
export function createOutbox({
  session,
  client,
  store,
  createId,
  onRecorded,
}: {
  session: AppSession;
  client: Pick<ReturnType<typeof createFieldSyncClient>, 'request' | 'checkAccess'>;
  store: OutboxStore;
  createId: () => string;
  /** Refresh open history once after a pass that recorded time. */
  onRecorded?: () => void;
}) {
  let pass: Promise<void> | null = null;
  let again = false;
  let seen = '';
  /** Deletions that wait for the send in flight or run. The pass sends nothing more before they are done. */
  let deletions = 0;
  /** The end of the last pass or deletion: they run one after the other. */
  let line: Promise<unknown> = Promise.resolve();

  function inLine<T>(work: () => Promise<T>): Promise<T> {
    const done = line.then(work);
    line = done.catch(() => undefined);
    return done;
  }

  async function sendEvent(binding: Binding, event: StoredTimeEvent): Promise<TimeEventResponse | null> {
    // The app starts no send from the background, also when it was left while the store still read.
    const visit = session.visit();
    if (visit === null) return null;
    const startedMs = performance.now();
    /** That clock stands still while the phone sleeps. So once the app was left, the wait is unknown and counts as too long. */
    const waitedMs = () =>
      session.visit() === visit ? performance.now() - startedMs : Number.POSITIVE_INFINITY;
    const answer = await client.request(
      binding,
      {
        path: FIELD_SYNC_OPERATIONS_PATH,
        method: 'POST',
        body: JSON.stringify({ operations: [timeEventEnvelope(event, new Date())] }),
        onlyOpen: true,
      },
      z.unknown(),
    );
    if (answer.kind === 'ok') {
      // The server took the session for somebody else's, or its organization is another one by now.
      const codes = resultCodes.safeParse(answer.value).data?.results ?? [];
      if (codes.some(({ code }) => code === 'unauthenticated' || code === 'organization_mismatch'))
        void client.checkAccess();
      return { status: 200, body: answer.value, waitedMs: waitedMs() };
    }
    // A refusal of the person says nothing about the event. The client has asked who they are now.
    if (answer.kind !== 'refused' || answer.verdict.code === 'forbidden') return null;
    return { status: answer.status, body: answer.verdict, waitedMs: waitedMs() };
  }

  /** Sends what the live session's person has in its organization, as far as the server records it now. */
  async function sendChain(): Promise<void> {
    const binding = session.binding();
    const owner = binding && ownerOf(binding);
    if (!binding || !owner) return;
    let recorded = false;
    await sendTimeChain({
      head: async () => {
        const { next } = await store.read(owner);
        return deletions === 0 ? next : undefined;
      },
      // The binding the rows were read for: the client sends nothing once that session or organization is over.
      send: (event) => sendEvent(binding, event),
      settle: (event, answer) => {
        if (answer.kind === 'recorded') recorded = true;
        const stored = store.change(
          owner,
          (current) => outboxAfterAnswer(current, owner, event.operationId, answer, new Date()),
          answer.kind === 'stopped',
        );
        // A recorded answer may be lost: the server answers the resend as `replayed`.
        if (answer.kind === 'recorded') return stored;
        // Without its verdict a time of a wrong clock would go out again, and be recorded once the clock is right.
        return stored.catch(() =>
          store.keepStop({ ...owner, timeEventId: event.operationId, ...answer.verdict }),
        );
      },
    }).finally(() => {
      if (recorded && session.isLive(binding)) onRecorded?.();
    });
  }

  /** One pass. A call during a pass asks for one more after it, so nothing tapped meanwhile waits for the next trigger. */
  function send(): Promise<void> {
    again = true;
    return (pass ??= inLine(run));
  }
  /**
   * Runs `work`, which deletes events, after the send in flight and before the next one: the server may still
   * record what is on its way (decision 0010, invariant 6). What stays is sent afterwards.
   */
  function betweenSends(work: () => Promise<void>) {
    deletions += 1;
    const turn = line;
    const done = inLine(work).finally(() => {
      deletions -= 1;
      void send();
    });
    return { turn, done };
  }
  async function run(): Promise<void> {
    while (again) {
      again = false;
      // A store that does not answer keeps its events, and the next trigger tries again.
      await sendChain().catch(() => undefined);
    }
    // In the same step as the last look at `again`, so no call falls between.
    pass = null;
  }

  /** Sends at the start, at each return to the app, for another person or organization, and once the server answers again. */
  function follow(): void {
    const state = session.state();
    const visit = session.visit();
    if (state.status !== 'signedIn' || visit === null) return;
    const now = [session.binding()?.generation, visit, state.check === 'confirmed'].join();
    if (now === seen) return;
    seen = now;
    void send();
  }
  session.subscribe(follow);

  /** Fixes a tap at this moment for the signed-in person; null before the server named their organization. */
  function tap(
    action: ClockTap['action'],
    selection: ClockTap['selection'],
    clock: SeenClock,
  ): ClockTap | null {
    const binding = session.binding();
    const owner = binding && ownerOf(binding);
    return (
      owner && { owner, operationId: createId(), capturedAt: new Date(), action, selection, seen: clock }
    );
  }

  /** Puts a tap on the phone, then sends. After `not_saved` the same tap can be saved again. */
  async function save({ owner, seen: clock, ...event }: ClockTap): Promise<SaveResult> {
    try {
      await store.change(owner, (current) =>
        outboxWithEvent(current, owner, {
          command: {
            operationId: event.operationId,
            action: event.action,
            selection: event.selection,
            expectedSessionId: clock?.state.sessionId ?? null,
            expectedVersion: clock?.state.sessionVersion ?? null,
          },
          base: clock?.state ?? null,
          readAt: clock?.readAt ?? null,
          capturedAt: event.capturedAt,
          triedOnline: false,
          wipeGeneration: NO_WIPE_SIGNAL,
        }),
      );
    } catch {
      return 'not_saved';
    }
    void send();
    return 'on_device';
  }

  return { tap, save, send, betweenSends };
}
