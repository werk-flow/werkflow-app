import { jobVisitOutcomePayloadSchema, type JobVisitOutcomePayload } from '@werkflow/contracts/visit-outcome';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import type { OperationAnswer, StoredOperation } from '@/operations/operation-store';
import type { createPacks } from '@/store/packs';
import { coalesce, createPasses, ownerOf } from '@/operations/passes';
import { watchLosses } from '@/session/losses';
import type { AppSession } from '@/session/session';
import type { Owner } from '@/store/day-store';
import type { NewOutcome, OutcomeStore, StoredOutcome } from '@/visit-outcome/outcome-store';

export type VisitOutcomesState = {
  /** Names whose reports these are; empty while nobody's. */
  person: string;
  /** The person's reports on this phone; null until its store answered. */
  outcomes: readonly StoredOutcome[] | null;
  /** Reading or attaching an outcome failed. */
  failed: boolean;
  readFailed: boolean;
  failedAttachments: ReadonlySet<string>;
  sending: boolean;
  /** The latest receipt for each job during this sign-in. */
  arrived: readonly { report: JobVisitOutcomePayload; operationId: string; awaitingPack: boolean }[];
};
/**
 * Whether the person reported the job as „Erledigt“, so more work on it is not the next step. A pack the
 * server confirmed after the report arrived counts instead: the office may have opened the job again.
 */
export const isReportedDone = (
  { outcomes, arrived }: Pick<VisitOutcomesState, 'outcomes' | 'arrived'>,
  jobId: string,
): boolean =>
  (outcomes ?? []).some((outcome) => outcome.jobId === jobId && outcome.report?.outcome === 'done') ||
  arrived.some(
    ({ report, awaitingPack }) => report.jobId === jobId && report.outcome === 'done' && awaitingPack,
  );

const NOTHING: VisitOutcomesState = {
  person: '',
  outcomes: null,
  failed: false,
  readFailed: false,
  failedAttachments: new Set(),
  sending: false,
  arrived: [],
};

/** `on_device` says that the phone holds the report. `decided`: another one of the job stands there. */
export type OutcomeSaveResult = 'on_device' | 'not_saved' | 'decided';

const keyOf = (owner: Owner | null): string => (owner ? `${owner.userId} ${owner.organizationId}` : '');

/**
 * How a person's visits ended, until the server has it (decision 0010, the amendment on a visit's
 * outcome). A report goes last: it waits for unsent time and for unsent work of its job, so „Erledigt“
 * is not refused for an end of the clock that lies on the same phone, and no later start opens the job again.
 */
export function createVisitOutcomes({
  session,
  client,
  store,
  sendBefore,
  sendOperations,
  createId,
  onAnswered,
  renew,
}: {
  session: AppSession;
  client: Pick<ReturnType<typeof createFieldSyncClient>, 'checkAccess'>;
  store: OutcomeStore;
  /** Sends the other work of the person, which goes before their reports. */
  sendBefore: () => Promise<unknown>;
  sendOperations: () => Promise<void>;
  createId: () => string;
  /** The server answered a report of this job, with a yes or a no. */
  onAnswered: (jobId: string) => void;
  renew: ReturnType<typeof createPacks>['renew'];
}) {
  let state = NOTHING;
  const failedAttachments = new Set<string>();
  const listeners = new Set<() => void>();
  const isLost = watchLosses(session);
  const ownerNow = (): Owner | null => {
    const binding = session.binding();
    return binding && ownerOf(binding);
  };
  function set(next: Partial<VisitOutcomesState>): void {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  }

  function receipt(operationId: string, report: JobVisitOutcomePayload) {
    return { operationId, report, awaitingPack: true };
  }

  // Only the last prerequisite leaving or a failed opening read can make a notice start a pass.
  let owed = false;
  function freed(rows: readonly StoredOutcome[]): boolean {
    const waiting = new Set(
      state.outcomes?.filter((row) => row.ahead.length > 0).map((row) => row.operationId),
    );
    return rows.some(
      (row) =>
        (row.state === 'saved' || row.state === 'sent') &&
        row.report &&
        row.ahead.length === 0 &&
        waiting.has(row.operationId),
    );
  }

  async function refresh(): Promise<void> {
    const binding = session.binding();
    const owner = binding && ownerOf(binding);
    if (!owner) return;
    const rows = await store.read(owner).catch(() => null);
    if (!session.isLive(binding)) return;
    // Keep the previous rows so the next good read can still see what cleared.
    if (!rows) return set({ failed: true, readFailed: true });
    for (const id of failedAttachments)
      if (!rows.some((row) => row.operationId === id && row.state === 'saved')) failedAttachments.delete(id);
    const recorded = rows.flatMap(({ state: status, operationId, report }) =>
      status === 'recorded' && report ? [receipt(operationId, report)] : [],
    );
    owed ||= freed(rows);
    const past = state.arrived.filter(({ report }) => !rows.some((row) => row.jobId === report.jobId));
    set({
      outcomes: rows.filter((row) => row.state !== 'recorded'),
      failed: failedAttachments.size > 0,
      readFailed: false,
      failedAttachments: new Set(failedAttachments),
      arrived: [...past.map((item) => ({ ...item, awaitingPack: false })), ...recorded],
    });
  }
  const renewed = new Set<string>();
  const catchUp = createPasses(session, async (binding, owner) => {
    await refresh();
    for (const row of await store.read(owner)) {
      if (!session.isLive(binding)) return;
      if (row.state !== 'recorded' && (row.state !== 'stopped' || renewed.has(row.operationId))) continue;
      const result = await renew(row.jobId);
      if (!session.isLive(binding)) return;
      if (result === 'ok' || result === 'gone') renewed.add(row.operationId);
    }
    await refresh();
  });

  function settled(operation: StoredOperation, answer: OperationAnswer) {
    const report = jobVisitOutcomePayloadSchema.safeParse(operation.payload).data;
    if (!report) return;
    renewed.delete(operation.operationId);
    if (answer.means === 'done') {
      set({
        arrived: [
          ...state.arrived.filter((item) => item.report.jobId !== report.jobId),
          receipt(operation.operationId, report),
        ],
        outcomes: state.outcomes?.filter((item) => item.operationId !== operation.operationId) ?? null,
      });
    }
    onAnswered(report.jobId);
    void catchUp();
  }
  session.subscribe(() => {
    const key = keyOf(ownerNow());
    if (key === state.person) return;
    owed = false;
    renewed.clear();
    failedAttachments.clear();
    set({ ...NOTHING, person: key });
    void refresh();
  });

  const send = createPasses(session, async (binding, owner) => {
    await refresh();
    if (!session.isLive(binding)) return;
    // sendBefore causes notices itself. A failed opening read stops before it can cause one.
    // Later failures wait for the next ordinary trigger (operations/passes.ts).
    owed = state.readFailed;
    if (owed) return;
    // Behind unsent time nothing goes, nor behind work that stopped.
    const mayGo = ({ state: stands, ahead }: StoredOutcome): boolean =>
      stands === 'sent' ||
      (stands === 'saved' && !ahead.some(({ what, stopped }) => stopped || what === 'time'));
    if (!state.outcomes?.some(mayGo)) return;
    set({ sending: true });
    try {
      await sendBefore();
      let attached = false;
      for (const { operationId, state: stands, ahead } of await store.read(owner)) {
        if (stands !== 'saved' || ahead.length > 0) continue;
        // In the box a report can no longer be changed, so without signal it does not get there.
        await client.checkAccess();
        const current = () => {
          const now = session.state();
          return (
            session.isLive(binding) &&
            session.visit() !== null &&
            now.status === 'signedIn' &&
            now.check === 'confirmed'
          );
        };
        if (!current()) break;
        try {
          if (await store.attach(owner, operationId, current)) attached = true;
        } catch {
          if (session.isLive(binding)) failedAttachments.add(operationId);
        }
        await refresh();
      }
      if (attached) await sendOperations();
    } finally {
      set({ sending: false });
      await refresh();
    }
  });

  /** Changes something, shows it and sends what may go now. */
  async function change(work: (owner: Owner) => Promise<boolean>): Promise<boolean | 'not_saved'> {
    const owner = ownerNow();
    const done =
      owner && !session.isOutdated() ? await work(owner).catch(() => 'not_saved' as const) : 'not_saved';
    await refresh();
    if (done === true) void send();
    return done;
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    state: (): VisitOutcomesState => state,
    refresh,
    prerequisitesChanged: coalesce(async () => {
      await refresh();
      if (owed && !state.readFailed) void send();
    }),
    settled,
    counted(ids: ReadonlySet<string>) {
      if (state.arrived.some((item) => ids.has(item.operationId)))
        set({
          arrived: state.arrived.map((item) =>
            ids.has(item.operationId) ? { ...item, awaitingPack: false } : item,
          ),
        });
    },
    send,
    /** Fixes a report at this moment for the signed-in person; null before the server named their organization. */
    press(report: JobVisitOutcomePayload): NewOutcome | null {
      const owner = ownerNow();
      const openedIn = session.binding()?.generation;
      return (
        owner && { owner, openedIn, operationId: createId(), capturedAt: new Date().toISOString(), report }
      );
    },
    /** Keeps a report on the phone in place of `replaces`, then sends. After `not_saved` the same one can be saved again. */
    async save(outcome: NewOutcome, replaces: string | null): Promise<OutcomeSaveResult> {
      if (
        keyOf(ownerNow()) !== keyOf(outcome.owner) ||
        session.isOutdated() ||
        isLost(outcome.owner, outcome.openedIn)
      )
        return 'not_saved';
      const held = await change(() => store.save(outcome, replaces));
      if (held !== true) return held === false ? 'decided' : held;
      return 'on_device';
    },
    /** „Erneut senden“. Answers whether the phone's store did it. */
    resend: async (operationId: string): Promise<boolean> =>
      (await change((owner) => store.release(owner, operationId))) === true,
    async remove(operationId: string): Promise<boolean | 'sealed'> {
      const owner = ownerNow();
      if (!owner || session.isOutdated()) return false;
      const result = await store.remove(owner, operationId).catch(() => false);
      await refresh();
      // A newer pack may already have retired the row while the question was open.
      if (!result && state.arrived.some((receipt) => receipt.operationId === operationId)) return 'sealed';
      return result;
    },
  };
}
