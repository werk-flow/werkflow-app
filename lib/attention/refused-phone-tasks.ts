// The office's „Vom Handy nicht übernommen“ tasks behind the attention Server
// Actions in `./actions`: phone operations the server refused, until a later
// send gets through or the office settles them (decision record 0010, the
// refusal record amendment). The database returns the open ones with the
// office's other pending sets (`./first-sets`, read_office_attention_sets),
// so they add no request. The sentences and links are made here, so the pages
// that show a task download none of them.

import { refusedWorkName, refusedWorkReason } from '@/lib/field-sync/refusal-copy';
import { jobDetailHref } from '@/lib/jobs/routes';
import { formatProfileName } from '@/lib/members/profile-name';
import { LIST_ROW_CAP } from '@/lib/supabase/query-batches';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { Constants } from '@werkflow/database-types';
import { TIME_CORRECTION_REQUEST_KIND, TIME_TRANSITION_KIND } from '@werkflow/contracts/operations';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import type { AttentionTask, RefusedPhoneWorkLink } from './types';

const refusedPhoneRowSchema = z.object({
  id: uuidSchema,
  // A release after this one may record a kind or a code this build does not know.
  kind: z.string(),
  code: z.string(),
  captured_at: z.string(),
  first_name: z.string().nullable(),
  last_name: z.string().nullable(),
  /** The job the operation named, while the organization still has it. */
  job_id: uuidSchema.nullable(),
  job_number: z.string().nullable(),
  job_title: z.string().nullable(),
  project_id: uuidSchema.nullable(),
  project_number: z.string().nullable(),
  /** Whether the caller decides this person's time corrections. */
  decides_corrections: z.boolean(),
  /** The state of the one correction the person filed after the refusal for the captured time; null for none or several. */
  correction_status: z.enum(Constants.public.Enums.time_correction_status).nullable(),
});

/** The set of read_office_attention_sets; it holds at most LIST_ROW_CAP + 1 rows, one more is an overflow. */
export const refusedPhoneSetSchema = z.object({
  field_sync_refusals: z.array(refusedPhoneRowSchema).max(LIST_ROW_CAP),
});

type RefusedPhoneRow = z.infer<typeof refusedPhoneRowSchema>;

/** The refusals of a clocked time that only a Zeitkorrektur can still record. */
const NEEDS_CORRECTION: ReadonlySet<string> = new Set(['correction_required', 'outside_recording_window']);

/**
 * Where the caller sees the person's corrections. „Anträge“ exists only for
 * who decides them and lists the open ones; the Verlauf shows Admin and Büro
 * every correction.
 */
function correctionLink(row: RefusedPhoneRow): RefusedPhoneWorkLink {
  const waitsForCaller =
    row.decides_corrections && (row.correction_status === null || row.correction_status === 'submitted');
  return {
    label: row.correction_status === null ? 'Zu den Zeitkorrekturen' : 'Zur Zeitkorrektur',
    href: waitsForCaller ? '/zeiterfassung?tab=approvals' : '/zeiterfassung?tab=history',
  };
}

/** The pages where the reader checks and adds what is missing. Admin and Büro may use each of them. */
function waysOn(row: RefusedPhoneRow): RefusedPhoneWorkLink[] {
  const links: RefusedPhoneWorkLink[] = [];
  const isClockedTime = row.kind === TIME_TRANSITION_KIND;
  if (row.kind === TIME_CORRECTION_REQUEST_KIND || (isClockedTime && NEEDS_CORRECTION.has(row.code)))
    links.push(correctionLink(row));
  // The day of a wrong device clock is no day to look at.
  if (isClockedTime && row.code !== 'device_clock_wrong')
    links.push({
      label: 'Zum Tag im Kalender',
      href: `/kalender?date=${formatBerlinLocalDate(row.captured_at)}`,
    });
  if (row.job_id)
    links.push({
      label: 'Zum Auftrag',
      href: jobDetailHref(
        { id: row.job_id, jobNumber: row.job_number },
        row.project_id ? { id: row.project_id, projectNumber: row.project_number } : null,
      ),
    });
  if (row.code === 'closed_period') links.push({ label: 'Zu den Perioden', href: '/zeiterfassung/perioden' });
  return links;
}

function jobLabel(row: RefusedPhoneRow): string | null {
  return [row.job_number, row.job_title].filter(Boolean).join(' · ') || null;
}

/** Only Admin and Büro read the refusal records, so nobody else gets these tasks. Oldest first, as the set is. */
export function deriveRefusedPhoneTasks({
  office,
}: {
  office: z.infer<typeof refusedPhoneSetSchema> | null;
}): AttentionTask[] {
  return (office?.field_sync_refusals ?? []).map((row) => ({
    sourceType: 'field_sync_refusal',
    sourceId: row.id,
    personName: formatProfileName({ first_name: row.first_name, last_name: row.last_name, email: null }),
    workName: refusedWorkName(row.kind),
    reason: refusedWorkReason(row.kind, row.code),
    capturedAt: row.captured_at,
    jobLabel: jobLabel(row),
    links: waysOn(row),
  }));
}
