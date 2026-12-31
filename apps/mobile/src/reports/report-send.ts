import { DOCUMENT_REGISTER_KIND, WORK_ARTIFACT_DRAFT_KIND } from '@werkflow/contracts/operations';
import { z } from '@werkflow/contracts/zod';
import { isPastUnsentLimit } from '@werkflow/domain/draft-limits';
import type { StoredOperation } from '@/operations/operation-store';
import { reportFormSchema, type ReportForm } from '@/reports/report-form';
import type { Owner } from '@/store/day-store';
import type { Database, DeviceStore } from '@/store/device-store';

export function readForm(form: string): ReportForm | null {
  try {
    const written: unknown = JSON.parse(form);
    return reportFormSchema.safeParse(written).data ?? null;
  } catch {
    // An unreadable draft stays for its author without hiding their other reports.
    return null;
  }
}

export function canSendReport({ since, form }: { since: string; form: string }): boolean {
  return !isPastUnsentLimit({ updatedAt: since }) && readForm(form) !== null;
}

const parent = z.object({ state: z.string(), since: z.string(), form: z.string() });
const photoParent = z.object({ report_id: z.string().nullable() });
const draft = z.object({ artifactId: z.string() });

/** Recheck the parent at each send. A list read before a long upload may already be obsolete. */
async function eligible(
  database: Database,
  { userId, organizationId }: Owner,
  id: string,
  state: 'ready' | 'sent',
) {
  const report = parent.safeParse(
    await database.first(
      'SELECT state, since, form FROM reports WHERE report_id = ? AND user_id = ? AND organization_id = ?',
      [id, userId, organizationId],
    ),
  ).data;
  return report?.state === state && canSendReport(report);
}

export async function maySendPhoto(database: Database, owner: Owner, id: string): Promise<boolean> {
  const photo = photoParent.safeParse(
    await database.first(
      // A pending registration can still stop the entire report. Let it settle before
      // another upload, without blocking the registration itself or unrelated reports.
      `SELECT report_id FROM photos WHERE document_id = ? AND user_id = ? AND organization_id = ?
         AND (state NOT IN ('saved','uploading') OR NOT EXISTS (
           SELECT 1 FROM photos AS sibling WHERE sibling.report_id = photos.report_id AND sibling.state = 'uploaded'
         ))`,
      [id, owner.userId, owner.organizationId],
    ),
  ).data;
  return !!photo && (photo.report_id === null || eligible(database, owner, photo.report_id, 'ready'));
}

export async function maySendOperation(
  device: DeviceStore,
  owner: Owner,
  operation: StoredOperation,
): Promise<boolean> {
  if (operation.kind === DOCUMENT_REGISTER_KIND)
    return device.useAfterRefusals((database) => maySendPhoto(database, owner, operation.operationId));
  if (operation.kind !== WORK_ARTIFACT_DRAFT_KIND) return true;
  const report = draft.safeParse(operation.payload).data;
  return (
    !!report && device.useAfterRefusals((database) => eligible(database, owner, report.artifactId, 'sent'))
  );
}
