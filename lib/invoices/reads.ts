import 'server-only';

import { isInventoryUnitCode } from '@/lib/inventory/units';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import { readWorkSkontoTerms } from '@/lib/offers/reads';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import { constrainedValue } from '@/lib/validation/constrained-value';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { deductionEntriesOf, draftAmounts, type DraftAmounts } from './amounts';
import { issueSnapshotSchema, type IssueSnapshot } from './issue-model';
import { draftLineSourceSchema } from './line-sources';
import { prepaymentSkontoOf, skontoBasisPointsOf } from './prepayment-skonto';
import type { InvoiceListQuery, InvoicePage } from './list-page';
import {
  INSTALMENT_KINDS,
  INVOICE_CHAIN_KINDS,
  INVOICE_KINDS,
  INVOICE_STATUSES,
  INVOICE_TAX_RATES,
  INVOICE_WORK_LABELS,
  ISSUED_STATUSES,
  MAX_DEDUCTED_INSTALMENTS,
  invoiceWorkKindSchema,
  type InvoiceDeductionEntry,
  type InvoiceDetail,
  type InvoiceLineValues,
  type InvoiceWorkKind,
} from './types';

// Internal readers: the page authorizes the current manager and resolves the
// organization before it calls one. A failed or malformed read throws; it
// never becomes an empty list or a missing invoice.

const invoicePageSchema = z.object({
  total: z.number().int().nonnegative(),
  hasAny: z.boolean(),
  waitingCount: z.number().int().nonnegative(),
  rows: z
    .array(
      z.object({
        id: uuidSchema,
        invoiceNumber: z.string().nullable(),
        status: z.string(),
        submitted: z.boolean(),
        kind: z.string(),
        clientName: z.string(),
        recipientName: z.string().nullable(),
        grossCents: z.number().int(),
        updatedAt: z.string(),
        refersTo: z
          .object({ kind: z.enum(['storno', 'korrektur']), invoiceNumber: z.string().nullable() })
          .nullable(),
      }),
    )
    .max(LIST_PAGE_SIZE),
});

/** One page of the organization's invoices, last changed first. */
export async function readInvoicePage(organizationId: string, query: InvoiceListQuery): Promise<InvoicePage> {
  const selected = await createSupabaseAdminClient().rpc('list_invoice_page', {
    p_organization_id: organizationId,
    ...(query.status ? { p_status: query.status } : {}),
    p_search: query.search,
    p_page: query.page,
    p_page_size: LIST_PAGE_SIZE,
  });
  const parsed = invoicePageSchema.safeParse(selected.data);
  if (selected.error || !parsed.success) throw new Error('invoice_page_read_failed');
  return {
    total: parsed.data.total,
    hasAnyInvoice: parsed.data.hasAny,
    waitingCount: parsed.data.waitingCount,
    entries: parsed.data.rows.map((row) => ({
      ...row,
      status: constrainedValue(INVOICE_STATUSES, row.status, 'invoices.status'),
      kind: constrainedValue(INVOICE_KINDS, row.kind, 'invoices.kind'),
    })),
  };
}

const lineSchema = z.object({
  name: z.string(),
  description: z.string(),
  quantity: z.string(),
  unit: z.string().refine(isInventoryUnitCode),
  unitPriceCents: z.number().int(),
  priceQuantity: z.literal([1, 10, 100, 1000]),
  taxRateBasisPoints: z.literal(INVOICE_TAX_RATES),
  netCents: z.number().int(),
});

const invoiceSchema = z.object({
  id: uuidSchema,
  invoiceNumber: z.string().nullable(),
  status: z.string(),
  version: z.number().int(),
  serviceStart: z.iso.date().nullable(),
  serviceEnd: z.iso.date().nullable(),
  paymentDueDays: z.number().int(),
  discountDays: z.number().int().nullable(),
  discountBasisPoints: z.number().int().nullable(),
  orderReference: z.string(),
  buyerReference: z.string(),
  openingText: z.string(),
  closingText: z.string(),
  lineNetCents: z.number().int(),
  taxCents: z.number().int(),
  grossCents: z.number().int(),
  issueDate: z.iso.date().nullable(),
  issueSnapshot: z.unknown(),
  original: z.object({ documentId: uuidSchema, filed: z.boolean() }).nullable(),
  cancels: z.object({ id: uuidSchema, invoiceNumber: z.string(), issueDate: z.iso.date() }).nullable(),
  cancellationReason: z.string().nullable(),
  chain: z
    .array(
      z.object({
        id: uuidSchema,
        invoiceNumber: z.string().nullable(),
        status: z.string(),
        kind: z.enum(INVOICE_CHAIN_KINDS),
        issueDate: z.iso.date().nullable(),
      }),
    )
    .min(1),
  client: z.object({ id: uuidSchema, name: z.string() }),
  recipient: z.object({ id: uuidSchema, name: z.string(), address: z.string().nullable() }),
  work: z
    .object({ kind: invoiceWorkKindSchema, id: uuidSchema, number: z.string().nullable(), title: z.string() })
    .nullable(),
  lines: z.array(lineSchema).max(500),
  // In line order: the Leistung, article or reviewed position each line came from, or null.
  lineSources: z.array(draftLineSourceSchema.nullable()).max(500),
  kind: z.string(),
  instalmentCount: z.number().int().nonnegative(),
  // The oldest issued instalments of the work; instalmentCount says how many there are.
  instalments: z
    .array(
      z.object({
        id: uuidSchema,
        invoiceNumber: z.string(),
        issueDate: z.iso.date(),
        kind: z.string(),
        status: z.string(),
        lineNetCents: z.number().int(),
        grossCents: z.number().int(),
      }),
    )
    .max(200),
  // A Schlussrechnung's frozen deductions, a draft's deductible instalments now (the oldest 100).
  deductions: z
    .array(
      z.object({
        invoiceId: uuidSchema,
        invoiceNumber: z.string(),
        issueDate: z.iso.date(),
        kind: z.enum(INSTALMENT_KINDS),
        taxRateBasisPoints: z.literal(INVOICE_TAX_RATES),
        netCents: z.number().int(),
        taxCents: z.number().int(),
      }),
    )
    .max(MAX_DEDUCTED_INSTALMENTS * INVOICE_TAX_RATES.length),
  nonDeductibleCount: z.number().int().nonnegative(),
  nonDeductible: z
    .array(
      z.object({
        invoiceNumber: z.string(),
        kind: z.enum(INSTALMENT_KINDS),
        recipientName: z.string(),
      }),
    )
    .max(MAX_DEDUCTED_INSTALMENTS),
  deductibleCount: z.number().int().nonnegative(),
  deductible: z
    .array(
      z.object({
        invoiceId: uuidSchema,
        invoiceNumber: z.string(),
        issueDate: z.iso.date(),
        kind: z.enum(INSTALMENT_KINDS),
        taxCents: z.number().int(),
        rates: z
          .array(z.object({ taxRateBasisPoints: z.literal(INVOICE_TAX_RATES), netCents: z.number().int() }))
          .min(1)
          .max(INVOICE_TAX_RATES.length),
      }),
    )
    .max(MAX_DEDUCTED_INSTALMENTS),
  // The office removed the Skonto für Anzahlung from this Schlussrechnung draft.
  prepaymentSkontoRemoved: z.boolean(),
  // A Schlussrechnung's frozen Skonto für Anzahlung per rate; a Stornorechnung's, of the invoice it cancels.
  allowances: z
    .array(
      z.object({
        taxRateBasisPoints: z.literal(INVOICE_TAX_RATES),
        percentBasisPoints: z.number().int().min(1).max(10_000),
        basisCents: z.number().int(),
        amountCents: z.number().int(),
      }),
    )
    .max(INVOICE_TAX_RATES.length),
});

/** The invoice with each line's catalog source beside the line's values. */
const invoiceWithLineSourcesSchema = invoiceSchema
  .refine((invoice) => invoice.lineSources.length === invoice.lines.length)
  .transform(({ lineSources, lines, ...invoice }) => ({
    ...invoice,
    lines: lines.map((line, index) => ({ ...line, source: lineSources[index] ?? null })),
  }));

type WorkRow = { kind: InvoiceWorkKind; id: string; number: string | null };

/** The work's detail route; a job of a project redirects to its project's route. */
function workHref(work: WorkRow): string {
  if (work.kind === 'job') return jobDetailHref({ id: work.id, jobNumber: work.number });
  if (work.kind === 'project') return projectDetailHref({ id: work.id, projectNumber: work.number });
  return `/service/faelle/${encodeURIComponent(work.number ?? work.id)}`;
}

/** The amounts of the lines, or null while one of them is beyond what the line rule takes. */
function amountsOrNull(compute: () => DraftAmounts): DraftAmounts | null {
  try {
    return compute();
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/**
 * A Schlussrechnung draft's Skonto für Anzahlung now: the work's tiers from
 * its order (E2a), the tier the deducted Anzahlungsrechnungen reach, and what
 * it takes off per rate. Different tiers on the work's orders take nothing
 * off; so does a deleted work.
 */
async function draftPrepaymentSkonto(
  work: WorkRow | null,
  draft: { lines: InvoiceLineValues[]; deductions: InvoiceDeductionEntry[]; removed: boolean },
): Promise<Pick<InvoiceDetail, 'prepaymentSkonto' | 'allowances'>> {
  const terms =
    work && work.kind !== 'service_case'
      ? await readWorkSkontoTerms({ targetType: work.kind, targetId: work.id })
      : { success: true as const, tiers: [], source: null };
  if (!terms.success && terms.error !== 'skonto_terms_conflict' && terms.error !== 'work_not_found') {
    throw new Error('invoice_read_failed');
  }
  const prepaymentSkonto = prepaymentSkontoOf({
    tiers: terms.success ? terms.tiers : [],
    conflict: !terms.success && terms.error === 'skonto_terms_conflict',
    removed: draft.removed,
    deductions: draft.deductions,
    workNetCents: amountsOrNull(() => draftAmounts(draft.lines))?.undeducted.lineNetCents ?? 0,
  });
  const percent = skontoBasisPointsOf(prepaymentSkonto);
  const allowances =
    percent === null
      ? []
      : (amountsOrNull(() => draftAmounts(draft.lines, draft.deductions, percent))?.allowances ?? []);
  return { prepaymentSkonto, allowances };
}

/** The issue facts an issued invoice keeps: number, Rechnungsdatum and the snapshot it was checked with. */
type IssueFacts = { invoiceNumber: string; issueDate: string; snapshot: IssueSnapshot };

/**
 * One invoice of the organization with its lines, each line's catalog source
 * and, once issued, its issue facts; `null` when there is none. Only the server
 * reads the snapshot. get_invoice_with_billing_positions returns get_invoice's
 * answer, issue fields included, with the line sources added.
 */
export async function readIssuedInvoice(
  organizationId: string,
  invoiceId: string,
): Promise<(InvoiceDetail & { issue: IssueFacts | null }) | null> {
  const selected = await createSupabaseAdminClient().rpc('get_invoice_with_billing_positions', {
    p_organization_id: organizationId,
    p_invoice_id: invoiceId,
  });
  if (selected.error) throw new Error('invoice_read_failed');
  if (selected.data === null) return null;
  const parsed = invoiceWithLineSourcesSchema.safeParse(selected.data);
  if (!parsed.success) throw new Error('invoice_read_failed');
  const {
    work,
    issueSnapshot,
    chain,
    deductible,
    deductions,
    prepaymentSkontoRemoved,
    allowances,
    ...invoice
  } = parsed.data;
  let issue: IssueFacts | null = null;
  if (invoice.invoiceNumber !== null && invoice.issueDate !== null) {
    const snapshot = issueSnapshotSchema.safeParse(issueSnapshot);
    if (!snapshot.success) throw new Error('invoice_read_failed');
    issue = { invoiceNumber: invoice.invoiceNumber, issueDate: invoice.issueDate, snapshot: snapshot.data };
  }
  const status = constrainedValue(INVOICE_STATUSES, invoice.status, 'invoices.status');
  const kind = constrainedValue(INVOICE_KINDS, invoice.kind, 'invoices.kind');
  // A draft deducts what the work's instalments give now; an issued one what it froze.
  const deducted = status === 'entwurf' ? deductionEntriesOf(deductible) : deductions;
  // So with its Skonto für Anzahlung; only a Schlussrechnung draft reads the work's tiers.
  const skonto =
    status === 'entwurf' && kind === 'schlussrechnung' && !invoice.cancels
      ? await draftPrepaymentSkonto(work, {
          lines: invoice.lines,
          deductions: deducted,
          removed: prepaymentSkontoRemoved,
        })
      : { prepaymentSkonto: null, allowances };
  return {
    ...invoice,
    ...skonto,
    issue,
    status,
    kind,
    deductions: deducted,
    instalments: invoice.instalments.map((entry) => ({
      ...entry,
      kind: constrainedValue(INSTALMENT_KINDS, entry.kind, 'invoices.kind'),
      status: constrainedValue(ISSUED_STATUSES, entry.status, 'invoices.status'),
    })),
    chain: chain.map((entry) => ({
      ...entry,
      status: constrainedValue(INVOICE_STATUSES, entry.status, 'invoices.status'),
    })),
    work: work
      ? {
          kind: work.kind,
          label: `${INVOICE_WORK_LABELS[work.kind]} ${[work.number, work.title].filter(Boolean).join(' · ')}`,
          href: workHref(work),
        }
      : null,
  };
}

/** One invoice of the organization with its lines, for its page; `null` when there is none. */
export async function readInvoice(organizationId: string, invoiceId: string): Promise<InvoiceDetail | null> {
  const invoice = await readIssuedInvoice(organizationId, invoiceId);
  if (!invoice) return null;
  const { issue, ...detail } = invoice;
  if (!issue) return detail;
  // An issued invoice names the recipient as it was issued to, not as the customer reads now.
  const { name, address } = issue.snapshot.buyer;
  const cityLine = `${address.postalCode} ${address.city}`;
  return {
    ...detail,
    recipient: { id: detail.recipient.id, name, address: [...address.lines, cityLine].join(', ') },
  };
}
