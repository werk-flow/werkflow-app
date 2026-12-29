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
  store: Pick<ReportStore, 'read' | 'decisions'>,
  hasFiles: HasPhotoFiles,
  createId: () => string,
  busy: (report: OpenReport) => boolean,
  refresh: () => Promise<void>,
  send: () => Promise<void>,
) {
  function scope() {
    const binding = session.binding();
    const owner = binding && ownerOf(binding);
    if (!owner || session.isOutdated()) return null;
    return { owner, current: session.bindQuestion() };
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
  return {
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
      const snapshot: ReadonlyDraft<typeof draft> = draft;
      return {
        draft: snapshot,
        current: active.current,
        wording,
        /** Call once per press. Retry a failed write with the returned save function. */
        capture(answer: CustomerAnswer, png: Uint8Array | null) {
          if (!current()) return null;
          const ids = { operationId: createId(), draftOperationId: createId() };
          const ink = png && { png, signature: { actionId: createId(), documentId: createId() } };
          const payload = decisionPayload(draft, answer, ids, ink);
          if (!payload) return null;
          const capture: Capture = {
            ...ids,
            changedAt: report.changedAt,
            draft,
            wording,
            payload,
            capturedAt: new Date().toISOString(),
            png: png && new Uint8Array(png),
          };
          return {
            operationId: ids.operationId,
            save: () => save(active.owner, capture, current),
          };
        },
      } as const;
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
