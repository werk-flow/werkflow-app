import type { JobVisitOutcomePayload } from '@werkflow/contracts/visit-outcome';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import { createPasses, ownerOf } from '@/operations/passes';
import type { AppSession } from '@/session/session';
import type { Owner } from '@/store/day-store';
import type { NewOutcome, OutcomeStore, StoredOutcome } from '@/visit-outcome/outcome-store';

export type VisitOutcomesState = {
  /** Names whose reports these are; empty while nobody's. */
  person: string;
  /** The person's reports on this phone; null until its store answered. */
  outcomes: readonly StoredOutcome[] | null;
  /** The phone's store did not answer. */
  failed: boolean;
  sending: boolean;
  /** What the server took since the app started. The phone holds nothing of it any more. */
  arrived: readonly { report: JobVisitOutcomePayload; at: string }[];
};
/**
 * Whether the person reported the job as „Erledigt“, so more work on it is not the next step. A pack the
 * server confirmed after the report arrived counts instead: the office may have opened the job again.
 */
export const isReportedDone = (
  { outcomes, arrived }: Pick<VisitOutcomesState, 'outcomes' | 'arrived'>,
  jobId: string,
  confirmedAt: string,
): boolean =>
  (outcomes ?? []).some((outcome) => outcome.jobId === jobId && outcome.report?.outcome === 'done') ||
  arrived.some(
    ({ report, at }) =>
      report.jobId === jobId && report.outcome === 'done' && Date.parse(at) >= Date.parse(confirmedAt),
  );

const NOTHING: VisitOutcomesState = {
  person: '',
  outcomes: null,
  failed: false,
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
}) {
  let state = NOTHING;
  const listeners = new Set<() => void>();
  const ownerNow = (): Owner | null => {
    const binding = session.binding();
    return binding && ownerOf(binding);
  };
  function set(next: Partial<VisitOutcomesState>): void {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  }

  /** Reads the person's reports again. One that lay in the box and is gone has arrived. */
  async function refresh(): Promise<void> {
    const owner = ownerNow();
    if (!owner) return;
    const outcomes = await store.read(owner).catch(() => null);
    if (keyOf(ownerNow()) !== keyOf(owner)) return;
    if (!outcomes) return set({ failed: true });
    const answered = (state.outcomes ?? []).filter(
      ({ operationId, state: stood }) =>
        stood === 'sent' && outcomes.find((outcome) => outcome.operationId === operationId)?.state !== 'sent',
    );
    const arrived = answered.flatMap(({ operationId, report }) =>
      report && !outcomes.some((outcome) => outcome.operationId === operationId)
        ? [{ report, at: new Date().toISOString() }]
        : [],
    );
    set({ outcomes, failed: false, arrived: [...state.arrived, ...arrived] });
    for (const { jobId } of answered) onAnswered(jobId);
  }
  session.subscribe(() => {
    const key = keyOf(ownerNow());
    if (key === state.person) return;
    set({ ...NOTHING, person: key });
    void refresh();
  });

  const send = createPasses(session, async (binding, owner) => {
    await store.forgetLost(new Date());
    await refresh();
    // Behind unsent time nothing goes, nor behind work that stopped. Once either is through, this runs again.
    const mayGo = ({ state: stands, ahead }: StoredOutcome): boolean =>
      stands === 'sent' ||
      (stands === 'saved' && !ahead.some(({ what, stopped }) => stopped || what === 'time'));
    if (!state.outcomes?.some(mayGo)) return;
    set({ sending: true });
    try {
      await sendBefore();
      for (const { operationId, state: stands, ahead } of await store.read(owner)) {
        if (stands !== 'saved' || ahead.length > 0) continue;
        // In the box a report can no longer be changed, so without signal it does not get there.
        await client.checkAccess();
        const now = session.state();
        if (!session.isLive(binding) || now.status !== 'signedIn' || now.check !== 'confirmed') break;
        await store.attach(owner, operationId);
        // Before its answer can be there: a report counts as arrived only once it was seen in the box.
        await refresh();
      }
      await sendOperations();
    } finally {
      set({ sending: false });
      await refresh();
    }
  });

  /** Changes something, shows it and sends what may go now. */
  async function change<T>(work: (owner: Owner) => Promise<T>): Promise<T | 'not_saved'> {
    const owner = ownerNow();
    const done = owner ? await work(owner).catch(() => 'not_saved' as const) : 'not_saved';
    await refresh();
    if (done !== 'not_saved') void send();
    return done;
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    state: (): VisitOutcomesState => state,
    refresh,
    send,
    /** Fixes a report at this moment for the signed-in person; null before the server named their organization. */
    press(report: JobVisitOutcomePayload): NewOutcome | null {
      const owner = ownerNow();
      return owner && { owner, operationId: createId(), capturedAt: new Date().toISOString(), report };
    },
    /** Keeps a report on the phone in place of `replaces`, then sends. After `not_saved` the same one can be saved again. */
    async save(outcome: NewOutcome, replaces: string | null): Promise<OutcomeSaveResult> {
      const held = await change(() => store.save(outcome, replaces));
      if (held !== true) return held === false ? 'decided' : held;
      const { jobId } = outcome.report;
      set({ arrived: state.arrived.filter(({ report }) => report.jobId !== jobId) });
      return 'on_device';
    },
    /** „Erneut senden“. Answers whether the phone's store did it. */
    resend: async (operationId: string): Promise<boolean> =>
      (await change((owner) => store.release(owner, operationId))) !== 'not_saved',
    remove: async (operationId: string): Promise<boolean> =>
      (await change((owner) => store.remove(owner, operationId))) !== 'not_saved',
  };
}
