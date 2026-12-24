import 'server-only';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { readCompleteRows } from '@/lib/supabase/query-batches';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import type { ReleaseQueueEntry } from './batch-release';
import { allowancePercentOf } from './prepayment-skonto';
import { readIssuedInvoice } from './reads';
import { issuedGrossCentsOf, unusualReasonsOf } from './unusual';

// The Admin's release list
// (supabase/migrations/20271004090000_list_the_invoices_waiting_for_release.sql):
// every submitted draft, oldest submission first, each read through the
// invoice reader the single release uses. The caller authorizes the Admin and
// resolves the organization first. A failed read throws.

/** The most waiting drafts the list reads; above it the list fails instead of hiding some. */
export const RELEASE_QUEUE_CAP = 200;
/** The error a read throws when more drafts wait than the list reads. */
export const RELEASE_QUEUE_OVERFLOW = 'invoice_release_queue_overflow';
/** How many drafts' facts are read at once. */
const DETAIL_READS_AT_ONCE = 8;

const waitingSchema = z.array(
  z.object({
    id: uuidSchema,
    version: z.number().int().min(1),
    submitted_at: z.string(),
    submitted_by_name: z.string().nullable(),
  }),
);
type Waiting = z.output<typeof waitingSchema>[number];

/** Every submitted draft of the organization with what stands out, in submission order. */
export async function readReleaseQueue(organizationId: string): Promise<ReleaseQueueEntry[]> {
  const admin = createSupabaseAdminClient();
  // The function orders by submission and id; the cap stays below one page, so pages never interleave.
  const { data, error } = await readCompleteRows(
    (from, to) => admin.rpc('list_submitted_invoices', { p_organization_id: organizationId }).range(from, to),
    RELEASE_QUEUE_CAP,
  );
  if (error?.code === 'row_overflow') throw new Error(RELEASE_QUEUE_OVERFLOW);
  const waiting = waitingSchema.safeParse(data);
  if (error || !waiting.success) throw new Error('invoice_release_queue_read_failed');
  const entries: Array<ReleaseQueueEntry | null> = [];
  for (let start = 0; start < waiting.data.length; start += DETAIL_READS_AT_ONCE) {
    const reads = waiting.data
      .slice(start, start + DETAIL_READS_AT_ONCE)
      .map((row) => entryOf(organizationId, row));
    entries.push(...(await Promise.all(reads)));
  }
  return entries.filter((entry) => entry !== null);
}

/** The draft's list entry; null when it was released or returned between the two reads. */
async function entryOf(organizationId: string, row: Waiting): Promise<ReleaseQueueEntry | null> {
  const invoice = await readIssuedInvoice(organizationId, row.id);
  // Every release, return and switch moves the version, so the same version is the same waiting draft.
  if (!invoice || invoice.status !== 'entwurf' || invoice.version !== row.version) return null;
  const grossCents = issuedGrossCentsOf(invoice);
  const skontoBasisPoints =
    invoice.kind === 'schlussrechnung' && grossCents !== null ? allowancePercentOf(invoice.allowances) : null;
  return {
    id: invoice.id,
    version: invoice.version,
    submittedAt: row.submitted_at,
    submittedByName: row.submitted_by_name,
    kind: invoice.kind,
    clientName: invoice.client.name,
    recipientName: invoice.recipient.id === invoice.client.id ? null : invoice.recipient.name,
    workLabel: invoice.work?.label ?? null,
    grossCents,
    skonto:
      skontoBasisPoints === null
        ? null
        : {
            basisPoints: skontoBasisPoints,
            netCents: invoice.allowances.reduce((sum, entry) => sum + entry.amountCents, 0),
          },
    deductedInvoiceIds:
      invoice.kind === 'schlussrechnung'
        ? [...new Set(invoice.deductions.map((entry) => entry.invoiceId))]
        : [],
    reasons: unusualReasonsOf(invoice),
  };
}

const attemptsSchema = z.array(z.object({ invoice_id: uuidSchema, attempt_key: uuidSchema }));

/** Which invoices `actorId` issued under any of `attemptKeys`, one press's keys (at most BATCH_RELEASE_MAX). */
export async function readIssueAttempts(
  organizationId: string,
  actorId: string,
  attemptKeys: readonly string[],
): Promise<Array<{ invoiceId: string; attemptKey: string }>> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await readCompleteRows(
    (from, to) =>
      admin
        .rpc('list_invoice_issue_attempts', {
          p_organization_id: organizationId,
          p_actor_id: actorId,
          p_attempt_keys: [...attemptKeys],
        })
        .range(from, to),
    attemptKeys.length,
  );
  const attempts = attemptsSchema.safeParse(data);
  if (error || !attempts.success) throw new Error('invoice_issue_attempts_read_failed');
  return attempts.data.map((row) => ({ invoiceId: row.invoice_id, attemptKey: row.attempt_key }));
}
