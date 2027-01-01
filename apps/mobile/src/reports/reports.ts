import { deliverDecision } from '@/customer-decisions/send';
import { createDecisions } from '@/customer-decisions/decisions';
import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import { visitWindow } from '@/reports/visit-window';
import { z } from '@werkflow/contracts/zod';
import { isPastUnsentLimit } from '@werkflow/domain/draft-limits';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import type { AnswerRule } from '@/operations/operation-store';
import { coalesce, createPasses, ownerOf } from '@/operations/passes';
import type { createPhotos, PhotoSaveResult, TakenPhoto } from '@/photos/photos';
import { newReportForm, reportFormSchema, type ReportForm } from '@/reports/report-form';
import {
  NO_ACCESS,
  ReportUnavailable,
  reportAnswered,
  type ReportStore,
  type StoredReport,
} from '@/reports/report-store';
import { watchLosses } from '@/session/losses';
import type { AppSession, Binding } from '@/session/session';
import type { Owner } from '@/store/day-store';

/** A report as the form holds it. It names its person, so a late write never lands with somebody else. */
export type OpenReport = {
  readonly owner: Owner;
  reportId: string;
  jobId: string;
  form: ReportForm;
  unsaved?: boolean;
  /** In memory only. An editor opened before a store replacement cannot repopulate it. */
  generation?: number;
  /** The session's generation that opened it. A lost membership voids it (session/losses.ts). */
  openedIn?: number | undefined;
};
/** The job a report is started for, and since when the person's clock runs on it, if it does. */
type ReportStart = {
  jobId: string;
  jobLabel: string;
  startedAt: string | null;
  ownTime?: FieldWorkPack['ownTime'] | undefined;
};
export type ReportsState = {
  /** Names whose reports these are; empty while nobody's. */
  person: string;
  /** The person's reports on this phone; null until its store answered. */
  reports: readonly StoredReport[] | null;
  /** The phone's store did not answer. */
  failed: boolean;
  sending: boolean;
  waiting: Awaited<ReturnType<ReportStore['list']>>['waiting'];
  /** What the server took since the app started. The phone holds nothing of it any more. */
  arrived: readonly { reportId: string; jobId: string; title: string }[];
};
const NOTHING: ReportsState = {
  person: '',
  reports: null,
  failed: false,
  sending: false,
  arrived: [],
  waiting: [],
};

/** Why a picture is not at the report. `left` can be saved again: their files are still there. */
export type PhotosTaken = {
  problem: Exclude<PhotoSaveResult, 'on_device'> | null;
  left: readonly TakenPhoto[];
};

const fileNameOf = (uri: string): string => uri.slice(uri.lastIndexOf('/') + 1);
const arrivedSchema = z
  .object({ artifactId: z.string(), jobId: z.string(), title: z.string() })
  .transform(({ artifactId, jobId, title }) => ({ reportId: artifactId, jobId, title }));

const keyOf = (owner: Owner | null): string => (owner ? `${owner.userId} ${owner.organizationId}` : '');

/**
 * The Arbeitsnachweise a person writes on site, until the server has them (decision 0010, the report draft
 * amendment). The text is stored as it is typed. Nothing leaves the phone before its person saved the
 * report. Then its photos go, and only once each is registered the report itself, so a photo that
 * stopped shows as what it is and never as a report the server calls invalid.
 */
export function createReports({
  session,
  client,
  store,
  photos,
  sendOperations,
  createId,
  onArrived,
}: {
  session: AppSession;
  client: Pick<ReturnType<typeof createFieldSyncClient>, 'checkAccess' | 'request' | 'putSignature'>;
  store: ReportStore;
  photos: ReturnType<typeof createPhotos>;
  sendOperations: () => Promise<void>;
  createId: () => string;
  /** The server has a report of this job. */
  onArrived: (jobId: string) => void;
}) {
  let state = NOTHING;
  const listeners = new Set<() => void>();
  const ownerNow = (): Owner | null => {
    const binding = session.binding();
    return binding && ownerOf(binding);
  };
  function set(next: Partial<ReportsState>): void {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  }

  /** Reads the person's reports again. */
  async function refresh(): Promise<void> {
    const binding = session.binding();
    const owner = binding && ownerOf(binding);
    if (!owner) return set(NOTHING);
    const list = await store.list(owner).catch(() => null);
    if (!session.isLive(binding)) return;
    // A failed read can mean a refusal is still waiting for space on the phone.
    // Never show a stale answer or let its draft receipt stand in for it.
    const hidden = new Set(
      (list ? list.waiting.filter((item) => item.refusal === NO_ACCESS) : state.waiting).map(
        (item) => item.reportId,
      ),
    );
    if (!list) {
      // The report may have arrived just before the first read of its decision.
      for (const report of state.reports ?? []) if (report.decision) hidden.add(report.reportId);
    }
    const arrived = state.arrived.filter((item) => !hidden.has(item.reportId));
    set(list ? { ...list, failed: false, arrived } : { failed: true, waiting: [], arrived });
  }
  // The rows are stopped, and what only the open app holds goes. A queued write asks `editable` in its turn.
  const isLost = watchLosses(session, (loss, isIn) => {
    const stopped = 'memberships' in loss ? store.revokeUnlisted(loss) : store.revoke(loss);
    void stopped.catch(() => set({ failed: true }));
    for (const [id, { owner }] of failedEdits) if (isIn(owner)) failedEdits.delete(id);
    const sources: string[] = [];
    for (const [id, { owner, left }] of imports)
      if (isIn(owner)) {
        sources.push(...left.map((photo) => photo.source));
        imports.delete(id);
      }
    void photos.dropSources(sources);
  });
  session.subscribe(() => {
    const owner = ownerNow();
    const key = keyOf(owner);
    if (key === state.person) return;
    set({ ...NOTHING, person: key });
    void refresh();
  });

  /** Stops what no send may take along: a report that waited too long, and one whose photo says that the job is lost. */
  async function stopOverdue(owner: Owner): Promise<StoredReport[]> {
    try {
      return await readyReports(owner);
    } catch (error) {
      if (keyOf(ownerNow()) === keyOf(owner)) set({ failed: true });
      throw error;
    }
  }

  async function readyReports(owner: Owner): Promise<StoredReport[]> {
    for (const { reportId, state: stands, since, photos: taken } of await store.read(owner)) {
      if (stands !== 'ready') continue;
      if (taken.some(({ reason }) => reason === NO_ACCESS)) await store.stop(owner, reportId, NO_ACCESS);
      else if (isPastUnsentLimit({ updatedAt: since })) await store.expire(owner, reportId, since);
    }
    return (await store.read(owner)).filter(({ state: stands }) => stands === 'ready' || stands === 'sent');
  }

  async function forgetLost(now: Date) {
    const { expired, decisions } = await store.forgetLost(now, (id) => {
      for (const batch of imports.values())
        if (batch.reportId === id) return batch.left.map((photo) => photo.source);
      return [];
    });
    for (const id of expired) {
      deleted.set(id, 'done');
      unwritten.delete(id);
      failedEdits.delete(id);
      for (const [key, batch] of imports) if (batch.reportId === id) imports.delete(key);
    }
    // Also with nothing expired: at a start, the picker may have left a file of an earlier run.
    await photos.tidy();
    return expired.length > 0 || decisions;
  }

  const sendDrafts = coalesce(async () => {
    const binding = session.binding();
    const owner = binding && ownerOf(binding);
    if (!owner || session.isOutdated() || session.visit() === null) return;
    if ((await stopOverdue(owner)).length === 0) return refresh();
    set({ sending: true });
    try {
      await photos.send();
      await sendOperations();
      for (const report of await stopOverdue(owner)) {
        if (
          !report.form ||
          report.state !== 'ready' ||
          !report.photos.every(({ state: at }) => at === 'registered')
        )
          continue;
        // In the box a report can no longer be changed, so without signal it does not get there.
        await client.checkAccess();
        const current = () => {
          const now = session.state();
          return (
            session.isLive(binding) &&
            now.status === 'signedIn' &&
            now.check === 'confirmed' &&
            session.visit() !== null
          );
        };
        if (!current()) break;
        await store.attach(owner, report.reportId, createId, current);
      }
      await sendOperations();
    } finally {
      set({ sending: false });
      await refresh();
    }
  });

  // A draft can arrive through any operations pass. Join live attempts and remember
  // finished ones only for the report pass that would otherwise repeat them.
  const inFlight = new Map<string, Promise<void>>();
  const tried = new Set<string>();
  function deliver(binding: Binding, owner: Owner, id: string) {
    const key = `${binding.generation} ${id}`;
    if (tried.has(key)) return;
    const running = inFlight.get(key);
    if (running) return running;
    const attempt = deliverDecision(store.deliveries, session, client, binding, owner, id, refresh).finally(
      () => {
        inFlight.delete(key);
        const pass = passes.settled();
        if (!pass) return;
        tried.add(key);
        void pass.then(() => tried.delete(key));
      },
    );
    inFlight.set(key, attempt);
    return attempt;
  }

  const passes = createPasses(session, async (binding, owner, pending) => {
    await sendDrafts();
    // The draft's access check may have queued another pass. Attempt the decision only once.
    if (pending() || !session.isLive(binding) || session.isOutdated()) return;
    for (const { operation_id } of await store.deliveries.list(owner))
      await deliver(binding, owner, operation_id);
  });

  function send() {
    tried.clear();
    return passes();
  }

  const isListed = (id: string): boolean => state.reports?.some(({ reportId }) => reportId === id) ?? false;

  /** The newest text of each report that is not stored yet. Letters come faster than the store takes them. */
  type Edit = { report: OpenReport; stored: boolean };
  const unwritten = new Map<string, Edit>();
  const failedEdits = new Map<string, OpenReport>();
  let generation = 0;
  const editable = (report: OpenReport) =>
    (report.generation ?? 0) === generation &&
    !deleted.has(report.reportId) &&
    !isLost(report.owner, report.openedIn);
  const opened = () => ({ generation, openedIn: session.binding()?.generation });
  store.onDiscard(() => {
    generation++;
    unwritten.clear();
    failedEdits.clear();
    imports.clear();
    set({ ...NOTHING, person: state.person });
  });
  let writing: Promise<void> | null = null;
  /** What its person deleted. A page takes letters until it is gone, and none may bring the report back. */
  const deleted = new Map<string, 'removing' | 'done'>();
  async function isStored({ owner, reportId, form }: OpenReport): Promise<boolean> {
    const reports = await store.read(owner).catch(() => []);
    const stored = reports.find((report) => report.reportId === reportId && report.state === 'draft')?.form;
    const words = (of: ReportForm) =>
      JSON.stringify(reportFormSchema.safeParse({ ...of, picking: undefined }).data);
    return !!stored && words(stored) === words(form);
  }
  async function drain(): Promise<void> {
    let isNew = false;
    for (let [edit] = unwritten.values(); edit; [edit] = unwritten.values()) {
      const next = edit.report;
      unwritten.delete(next.reportId);
      await store
        .write(next.owner, next, () => editable(next))
        .then(
          () => {
            edit.stored = true;
            failedEdits.delete(next.reportId);
            const batch = importOf(next);
            if (batch) batch.unsaved = undefined;
            isNew ||= !isListed(next.reportId);
          },
          async (error: unknown) => {
            // The picker's claim can fail while all the person wrote is stored already.
            const kept = next.form.picking && (await isStored(next));
            if (!editable(next)) return;
            if (kept || error instanceof ReportUnavailable) {
              failedEdits.delete(next.reportId);
              return;
            }
            // The letters stay. The picker did not open, so its claim goes.
            if (importOf(next)?.unsaved !== next)
              failedEdits.set(next.reportId, {
                ...next,
                form: { ...next.form, picking: undefined },
                unsaved: true,
              });
          },
        );
    }
    writing = null;
    // The Einsatz lists it from its first letter on. Its further text the lists get when the form is left.
    if (isNew) await refresh();
  }
  /** Keeps what stands in the form now. Answers whether the phone's store took it, or a newer state of the same form. */
  function write(report: OpenReport, picking = false): Promise<boolean> {
    if ((session.isOutdated() && !picking) || !editable(report)) return Promise.resolve(false);
    // Only edits still waiting for the same write share its result.
    const edit = unwritten.get(report.reportId) ?? { report, stored: false };
    if (
      keyOf(edit.report.owner) !== keyOf(report.owner) ||
      edit.report.jobId !== report.jobId ||
      edit.report.form.revisionId !== report.form.revisionId
    )
      return Promise.resolve(false);
    edit.report = report;
    unwritten.set(report.reportId, edit);
    return (writing ??= drain()).then(() => {
      if (!edit.stored || !editable(report)) return false;
      // Android has one picker claim. Another write, even on a different report, can supersede it.
      if (report.form.picking) return store.canRecover(report.owner, report.reportId).catch(() => false);
      return true;
    });
  }

  function reopen(report: OpenReport) {
    const edit = failedEdits.get(report.reportId);
    return edit &&
      keyOf(edit.owner) === keyOf(report.owner) &&
      edit.form.revisionId === report.form.revisionId
      ? edit
      : { ...report, ...opened() };
  }

  /** Changes something, shows it and sends what may go now. Answers whether the phone's store did it. */
  async function change(work: (owner: Owner) => Promise<void>): Promise<boolean> {
    const owner = ownerNow();
    const done =
      !session.isOutdated() &&
      owner !== null &&
      (await work(owner).then(
        () => true,
        () => false,
      ));
    await refresh();
    if (done) void send();
    return done;
  }

  // The editor can unmount while a photo is being converted. Keep its outstanding
  // files with the draft until they are stored or its owner deletes the draft.
  type PhotoImport = {
    owner: Owner;
    reportId: string;
    pending: number;
    left: readonly TakenPhoto[];
    replacing: boolean;
    rejected: Exclude<PhotosTaken['problem'], 'not_saved'>;
    unsaved: OpenReport | undefined;
  };
  const imports = new Map<string, PhotoImport>();
  photos.protectImports((source) => {
    // By name, which the picker makes unique: a listed folder can spell the same path differently.
    for (const batch of imports.values())
      if (batch.left.some((photo) => fileNameOf(photo.source) === fileNameOf(source))) return true;
    return false;
  });
  const importKey = (owner: Owner, id: string) => `${keyOf(owner)} ${id}`;
  function importOf({ owner, reportId }: OpenReport) {
    return imports.get(importKey(owner, reportId));
  }

  async function savePhotos(
    taken: readonly TakenPhoto[],
    report?: OpenReport,
    picking = false,
  ): Promise<PhotosTaken> {
    const first = taken[0];
    if (!first?.reportId) {
      const ok = report && (await write(report, picking));
      return { problem: ok ? null : 'not_saved', left: [] };
    }
    const key = importKey(first.owner, first.reportId);
    if (deleted.has(first.reportId) || (report && !editable(report))) {
      await photos.dropSources(taken.map((photo) => photo.source));
      return { problem: 'not_saved', left: [] };
    }
    const batch: PhotoImport = imports.get(key) ?? {
      owner: first.owner,
      reportId: first.reportId,
      pending: 0,
      left: [],
      replacing: false,
      rejected: null,
      unsaved: isListed(first.reportId) ? undefined : report,
    };
    // A new selection replaces a rejected photo. A retry continues that same selection.
    if (report) batch.replacing = Boolean(batch.rejected);
    batch.pending++;
    // Include in-flight sources in expiry cleanup even if conversion finishes later.
    batch.left = [...batch.left.filter((photo) => !taken.includes(photo)), ...taken];
    imports.set(key, batch);
    set({});
    const result =
      report && !(await write(report, picking))
        ? { problem: 'not_saved' as const, left: taken }
        : await keepPhotos(taken, batch);
    if (result.left.length) {
      // The retry lives in this process only. Leave its originals for the next start
      // to clean up. If the store is full, removal and expiry also queue them.
      await store.queueSourceCleanup(result.left.map((photo) => photo.source)).catch(() => undefined);
    }
    if (batch.replacing && !result.problem) batch.rejected = null;
    batch.pending--;
    batch.left = [...batch.left.filter((photo) => !taken.includes(photo)), ...result.left];
    if (!batch.pending && !batch.left.length && !batch.rejected) imports.delete(key);
    set({});
    return result;
  }

  /** Saves photos one after the other, and stops at the first the phone has no room for. */
  async function keepPhotos(taken: readonly TakenPhoto[], batch: PhotoImport): Promise<PhotosTaken> {
    let problem: PhotosTaken['problem'] = null;
    for (const [index, photo] of taken.entries()) {
      const result = await photos.save(photo);
      await refresh();
      if (result === 'not_saved') return { problem: result, left: taken.slice(index) };
      if (result !== 'on_device') {
        batch.replacing = false;
        batch.rejected = result;
        problem = result;
      }
    }
    return { problem, left: [] };
  }

  /** An empty report of the signed-in person. The phone stores it with its first change. */
  function start({ jobId, jobLabel, startedAt, ownTime }: ReportStart): OpenReport | null {
    const owner = ownerNow();
    if (!owner || session.isOutdated()) return null;
    const now = new Date();
    const visit = visitWindow(jobId, owner.userId, ownTime, startedAt, now);
    const form = newReportForm(createId(), jobLabel, now, visit.startedAt, visit.endedAt);
    return { owner, reportId: createId(), jobId, form, ...opened() };
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    state: (): ReportsState => state,
    refresh,
    forgetLost,
    send,
    settled: () => (inFlight.size ? Promise.all(inFlight.values()) : null),
    sendDrafts,
    start,
    decisions: createDecisions(
      session,
      client,
      store,
      photos.hasFiles,
      createId,
      (report) => !!writing || !!importOf(report) || deleted.has(report.reportId),
      async (resolution) => {
        if (resolution) {
          const { reportId, replacement } = resolution;
          const arrived = state.arrived.filter((item) => item.reportId !== reportId);
          if (replacement) arrived.push({ reportId, ...replacement });
          set({ arrived });
        }
        await refresh();
      },
      send,
    ),
    /**
     * What a job's screen opens with: the report its person was writing, else an empty one. Null while the
     * job's reports wait on the phone: then its person decides. Null too for a job nobody here can name.
     */
    opening({
      jobId,
      jobLabel,
      startedAt,
      ownTime,
    }: Omit<ReportStart, 'jobLabel'> & { jobLabel: string | null }): OpenReport | null {
      const owner = ownerNow();
      if (state.failed || !state.reports || writing) return null;
      const held = state.reports.filter((report) => report.jobId === jobId);
      const draft = held.findLast((report) => report.state === 'draft' && report.form);
      if (owner && draft?.form) return reopen({ owner, reportId: draft.reportId, jobId, form: draft.form });
      if (jobLabel !== null)
        for (const edit of failedEdits.values())
          if (
            editable(edit) &&
            edit.jobId === jobId &&
            keyOf(edit.owner) === keyOf(owner) &&
            !isListed(edit.reportId)
          )
            return edit;
      // A failed first write has no row yet. Its retry still belongs to this editor.
      for (const { unsaved: report } of imports.values())
        if (report?.jobId === jobId && keyOf(report.owner) === keyOf(owner) && !isListed(report.reportId))
          return report;
      if (held.length || state.waiting.some((row) => row.jobId === jobId) || jobLabel === null) return null;
      return start({ jobId, jobLabel, startedAt, ownTime });
    },
    write,
    importOf,
    async discardPhotos(report: OpenReport): Promise<boolean> {
      const batch = importOf(report);
      if (!batch || batch.pending || session.isOutdated() || keyOf(ownerNow()) !== keyOf(report.owner))
        return false;
      const discarded = await store.queueSourceCleanup(batch.left.map((photo) => photo.source)).then(
        () => true,
        () => false,
      );
      if (discarded) {
        imports.delete(importKey(report.owner, report.reportId));
        set({});
        await photos.tidy();
      }
      return discarded;
    },
    picker: { clear: store.clearPicker, empty: photos.emptyPicker, recover: photos.recoverPicker },
    /** Whether the report may take its picture back. Asked for the folder, a store that does not answer throws. */
    async canRecover({ owner, reportId }: OpenReport, fromFolder = false): Promise<boolean> {
      if (keyOf(ownerNow()) !== keyOf(owner)) return false;
      const answer = store.canRecover(owner, reportId, fromFolder);
      return fromFolder ? answer : answer.catch(() => false);
    },
    /** On leaving and before reopening, wait for the last letters and require a current read. */
    async left(): Promise<boolean> {
      const current = session.binding();
      await writing;
      await refresh();
      return !!current && session.isLive(current) && !state.failed && state.reports !== null;
    },
    /** The person saved the report: from now on it goes by itself. */
    async finish(report: OpenReport): Promise<boolean> {
      const binding = session.binding();
      if (
        !binding ||
        keyOf(ownerOf(binding)) !== keyOf(report.owner) ||
        importOf(report) ||
        !(await write(report)) ||
        importOf(report) ||
        !session.isLive(binding)
      )
        return false;
      return change((owner) => store.release(owner, report.reportId, report.form));
    },
    /** Opens a report to change it. Answers it, or null when it lies in the box or the store did not answer. */
    async open(reportId: string): Promise<OpenReport | null> {
      const current = session.binding();
      await writing;
      if (!current || !session.isLive(current) || session.isOutdated()) return null;
      const owner = ownerOf(current);
      if (!owner) return null;
      const reports = await store.open(owner, reportId).catch(() => null);
      if (!session.isLive(current)) return null;
      if (!reports) {
        await refresh();
        return null;
      }
      set({ reports });
      const report = reports.find((candidate) => candidate.reportId === reportId);
      return report?.form ? reopen({ owner, reportId, jobId: report.jobId, form: report.form }) : null;
    },
    resend(reportId: string): Promise<boolean> {
      const owner = ownerNow();
      if (!owner || imports.has(importKey(owner, reportId))) return Promise.resolve(false);
      return change((current) => store.release(current, reportId, session.bindQuestion()));
    },
    async remove(reportId: string, decisionId?: string): Promise<boolean> {
      const binding = session.binding();
      if (!binding || session.isOutdated() || deleted.has(reportId)) return false;
      const owner = ownerOf(binding);
      if (!owner) return false;
      const key = importKey(owner, reportId);
      const batch = imports.get(key);
      if (batch?.pending) return false;
      deleted.set(reportId, 'removing');
      unwritten.delete(reportId);
      await writing;
      const removed =
        session.isLive(binding) &&
        (await change((owner) =>
          store.remove(
            owner,
            reportId,
            batch?.left.map((photo) => photo.source),
            decisionId,
          ),
        ));
      if (removed) {
        deleted.set(reportId, 'done');
        failedEdits.delete(reportId);
        imports.delete(key);
      } else if (deleted.get(reportId) === 'removing') deleted.delete(reportId);
      await photos.tidy();
      return removed;
    },
    /** Puts pictures to a report, which is stored first: a photo belongs to one. */
    async addPhotos(
      report: OpenReport,
      pictures: readonly { uri: string; name?: string | undefined }[],
      picking = false,
    ): Promise<PhotosTaken> {
      const taken: TakenPhoto[] = [];
      for (const picture of pictures) {
        const photo = photos.take(report, picture, picking);
        if (!photo) return { problem: 'not_saved', left: [] };
        taken.push(photo);
      }
      return savePhotos(taken, report, picking);
    },
    savePhotos,
    removePhoto: (documentId: string): Promise<boolean> =>
      change((owner) => photos.remove(owner, documentId)),
    retryPhoto: (documentId: string): Promise<boolean> => change((owner) => photos.retry(owner, documentId)),
    /** What the server's answer to a report changes here (`rules` of operations/operations.ts). */
    answered: (async (database, owner, operation, answer) => {
      const wish = await reportAnswered(database, owner, operation, answer);
      if (typeof wish === 'string') return wish;
      const report = arrivedSchema.parse(operation.payload);
      const binding = session.binding();
      return () => {
        deleted.set(report.reportId, 'done');
        unwritten.delete(report.reportId);
        failedEdits.delete(report.reportId);
        if (!binding || !session.isLive(binding) || keyOf(owner) !== state.person) return;
        set({ arrived: [...state.arrived, report] });
        if (wish.decisionId) void deliver(binding, owner, wish.decisionId);
        onArrived(report.jobId);
      };
    }) satisfies AnswerRule,
  };
}
