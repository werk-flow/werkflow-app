import type { FieldArtifact } from '@werkflow/contracts/field-artifact';
import type { WorkArtifactDraftInput } from '@werkflow/contracts/work-artifact-draft';
import { WORK_ARTIFACT_LEGAL_NOTICE } from '@werkflow/copy/work-artifacts';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import { discardUnused, mayReviewAgain, readCurrent } from '@/customer-decisions/comparison';
import { reportFormSchema } from '@/reports/report-form';
import type { Capture, HasPhotoFiles } from '@/customer-decisions/decision-store';
import {
  blocksReview,
  decisionPayload,
  signableDraft,
  type CustomerAnswer,
} from '@/customer-decisions/rules';
import { ownerOf } from '@/operations/passes';
import type { OpenReport } from '@/reports/reports';
import type { ReportStore } from '@/reports/report-store';
import type { AppSession } from '@/session/session';
import type { Owner } from '@/store/day-store';

type ReadonlyDraft<T> = { readonly [K in keyof T]: ReadonlyDraft<T[K]> };

/** A preview belongs to one session. Keep the saved snapshot private even if the editor reuses its objects. */
export function createDecisions(
  session: AppSession,
  client: Pick<ReturnType<typeof createFieldSyncClient>, 'request'>,
  store: Pick<ReportStore, 'read' | 'decisions'>,
  hasFiles: HasPhotoFiles,
  createId: () => string,
  busy: (report: OpenReport) => boolean,
  refresh: (resolution?: {
    reportId: string;
    replacement: { title: string; jobId: string } | null;
  }) => Promise<void>,
  send: () => Promise<void>,
) {
  function scope() {
    const binding = session.binding();
    const owner = binding && ownerOf(binding);
    if (!binding || !owner || session.isOutdated()) return null;
    return { binding, owner, current: session.bindQuestion() };
  }
  async function save(owner: Owner, capture: Capture, current: () => boolean) {
    if (!current()) return 'not_saved' as const;
    const saved = await store.decisions.save(owner, capture, current, hasFiles).then(
      () => true,
      () => false,
    );
    await refresh();
    if (saved && current()) void send();
    return saved ? ('on_device' as const) : ('not_saved' as const);
  }
  function previewOf<T extends WorkArtifactDraftInput | FieldArtifact>(
    active: NonNullable<ReturnType<typeof scope>>,
    draft: T,
    jobId: string,
    changedAt: string,
    wording: string,
    current: () => boolean,
    persist: (capture: Capture<T>) => Promise<'on_device' | 'not_saved'>,
  ) {
    const snapshot: ReadonlyDraft<T> = draft;
    return {
      draft: snapshot,
      current: active.current,
      recorderId: active.owner.userId,
      wording,
      /** Call once per press. Retry a failed write with the returned save function. */
      capture(answer: CustomerAnswer, png: Uint8Array | null) {
        if (!current()) return null;
        const ids = { operationId: createId(), draftOperationId: createId() };
        const ink = png && { png, signature: { actionId: createId(), documentId: createId() } };
        const payload = decisionPayload(
          {
            ...draft,
            authorId: active.owner.userId,
            jobId,
            photos: 'photos' in draft ? draft.photos : draft.attachments,
          },
          answer,
          ids,
          ink,
        );
        if (!payload) return null;
        const capture: Capture<T> = {
          ...ids,
          changedAt,
          draft,
          wording,
          payload,
          capturedAt: new Date().toISOString(),
          png: png && new Uint8Array(png),
        };
        return {
          operationId: ids.operationId,
          save: () => persist(capture),
        };
      },
    } as const;
  }
  async function compare(id: string, open: () => boolean) {
    const active = scope();
    if (!active) return 'failed' as const;
    const { owner, binding } = active;
    const current = () => open() && active.current();
    const prior = await store.decisions.conflict(owner, id);
    if (!prior || !current()) return 'failed' as const;
    const guard = {
      mayDispatch: async () =>
        (await store.decisions.conflict(owner, id))?.operationId === prior.operationId && current(),
      onForbidden: async () => {
        try {
          await store.decisions.denied(owner, prior.operationId);
        } finally {
          await refresh();
        }
      },
    };
    const latest = await readCurrent(client, binding, guard, prior.jobId, id);
    if (typeof latest === 'string') return latest;
    if (!(await guard.mayDispatch())) return 'failed' as const;
    let saving = false;
    const settle = async (next: Capture<FieldArtifact> | null) => {
      if (saving || !current()) return false;
      saving = true;
      try {
        if (prior.documentId && !(await discardUnused(client, binding, guard, prior.documentId)))
          return false;
        await store.decisions.settle(owner, prior, next, current);
        if (active.current())
          await refresh({
            reportId: id,
            replacement: next && { title: next.draft.title, jobId: prior.jobId },
          });
        if (next && active.current()) void send();
        return active.current();
      } catch {
        return false;
      } finally {
        saving = false;
      }
    };
    const preview =
      latest && mayReviewAgain(prior.draft.revisionId, latest)
        ? previewOf(
            active,
            latest,
            prior.jobId,
            latest.capturedAt,
            WORK_ARTIFACT_LEGAL_NOTICE,
            current,
            async (capture) => ((await settle(capture)) ? 'on_device' : 'not_saved'),
          )
        : null;
    return {
      jobId: prior.jobId,
      previous: prior.draft,
      signed: prior.signed,
      latest,
      preview,
      current,
      office: () => settle(null),
    };
  }
  return {
    compare: (id: string, open = () => true) => compare(id, open).catch(() => 'failed' as const),
    async preview(open: OpenReport, wording: string, blockedPhoto?: (position: number) => void) {
      const active = scope();
      if (
        !active ||
        !wording.trim() ||
        busy(open) ||
        active.owner.userId !== open.owner.userId ||
        active.owner.organizationId !== open.owner.organizationId
      )
        return null;
      const current = () => active.current() && !busy(open);
      const rows = await store.read(active.owner);
      const report = rows.find((row) => row.reportId === open.reportId && row.jobId === open.jobId);
      if (
        !active.current() ||
        !report ||
        JSON.stringify(report.form) !== JSON.stringify(reportFormSchema.safeParse(open.form).data)
      )
        return null;
      const draft = signableDraft(report, active.owner.userId, busy(open));
      if (!draft) {
        const refused = report.photos.findIndex(blocksReview);
        if (refused >= 0) blockedPhoto?.(refused + 1);
        return null;
      }
      // A file can disappear without changing its row. Point to the exact tile the worker can remove.
      for (const [index, photo] of report.photos.entries()) {
        if (!current()) return null;
        if (!(await hasFiles([photo]))) {
          if (current()) blockedPhoto?.(index + 1);
          return null;
        }
      }
      if (!current()) return null;
      return previewOf(active, draft, report.jobId, report.changedAt, wording, current, (capture) =>
        save(active.owner, capture, current),
      );
    },
    async status(id: string) {
      const active = scope();
      if (!active) return null;
      const status = await store.decisions.status(active.owner, id);
      return active.current() ? status : null;
    },
    async reopen(id: string, operationId: string) {
      const active = scope();
      if (!active) return false;
      const done = await store.decisions
        .reopen(active.owner, id, operationId, createId(), active.current)
        .then(
          () => true,
          () => false,
        );
      await refresh();
      return done && active.current();
    },
  };
}

export type CustomerPreview = NonNullable<Awaited<ReturnType<ReturnType<typeof createDecisions>['preview']>>>;

export type Comparison = Exclude<Awaited<ReturnType<ReturnType<typeof createDecisions>['compare']>>, string>;
export type Review = CustomerPreview | NonNullable<Comparison['preview']>;
