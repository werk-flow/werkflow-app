import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { accountDigits, bookedValues, bookingCase } from './booking-schema';
import { exportKind } from './month-findings';
import {
  accountingDocumentKey,
  bookingDirections,
  exportPeriod,
  signedBooking,
  totalsMatch,
} from './month-preview';

const state = z.enum(['draft', 'handed_over', 'accepted', 'rejected', 'replaced']);
type State = z.output<typeof state>;
const answers = {
  draft: ['handed_over', 'rejected'],
  handed_over: ['accepted', 'rejected'],
  accepted: ['rejected'],
  rejected: [],
  replaced: [],
} as const satisfies Record<State, readonly State[]>;
const link = { organization_id: uuidSchema, export_id: uuidSchema };
const event = z
  .object({
    ...link,
    state,
    created_at: z.iso.datetime({ offset: true }),
    actor_name: z.string().nullable(),
    reason: z.string().nullable(),
  })
  .refine((e) => (e.state === 'rejected' ? !!e.reason?.trim() : e.reason === null));
const item = bookedValues.extend({
  ...link,
  ...bookingCase,
  position: z.number().int().positive(),
  kind: exportKind,
  source_id: uuidSchema,
  is_reversal: z.boolean(),
});
const partner = z.object({
  ...link,
  name: z.string().min(1),
  account_number: accountDigits,
  holder_kind: z.enum(['company', 'person']),
  first_name: z.string().nullable(),
});
const detail = exportPeriod.extend({
  id: uuidSchema,
  organization_id: uuidSchema,
  replaces_export_id: uuidSchema.nullable(),
  number: z.number().int().positive(),
  state,
  mapping_id: uuidSchema,
  mapping: z.object({
    chart: z.enum(['SKR03', 'SKR04']),
    adviser_number: z.number().int().min(1001).max(9999999),
    client_number: z.number().int().min(1).max(99999),
    account_length: z.number().int().min(4).max(8),
    fiscal_year_start_month: z.number().int().min(1).max(12),
    reversal_style: z.enum(['general_reversal', 'reversed_booking']),
    id: uuidSchema,
    organization_id: uuidSchema,
    version: z.number().int().positive(),
  }),
  items: z.array(item).min(1),
  partners: z.array(partner).min(1),
  events: z.array(event).min(1),
});
type Batch = z.output<typeof detail>;
const invalid = 'accounting_handover_invalid';

// The database gives the state by precedence. Timestamps can tie, so validate the set of events.
function validHistory(batch: Batch): boolean {
  const seen = new Set(batch.events.map((e) => e.state));
  if (seen.size !== batch.events.length || !seen.has('draft')) return false;
  if (seen.has('accepted') && !seen.has('handed_over')) return false;
  if (seen.has('replaced') && !seen.has('rejected')) return false;
  return state.options.findLast((s) => seen.has(s)) === batch.state;
}

function frozenDocuments(batch: Batch) {
  const partners = new Map(
    batch.partners.map(({ account_number, name, first_name, holder_kind }) => [
      account_number,
      { account_number, name, first_name, holder_kind },
    ]),
  );
  if (partners.size !== batch.partners.length) throw new Error(invalid);
  const documents = new Map<string, FrozenDocument>();
  for (const [index, line] of batch.items.entries()) {
    const {
      kind,
      source_id,
      is_reversal,
      document_date,
      document_number,
      account_number,
      organization_id,
      export_id,
      position,
      ...booking
    } = line;
    if (organization_id !== batch.organization_id || export_id !== batch.id) throw new Error(invalid);
    const partner = partners.get(account_number);
    if (!partner || position !== index + 1) throw new Error(invalid);
    const key = accountingDocumentKey(line);
    const doc: FrozenDocument = documents.get(key) ?? {
      kind,
      source_id,
      is_reversal,
      document_date,
      document_number,
      partner,
      sum_cents: 0,
      bookings: [],
    };
    if (
      doc.partner !== partner ||
      doc.document_date !== document_date ||
      doc.document_number !== document_number
    )
      throw new Error(invalid);
    doc.bookings.push(booking);
    doc.sum_cents += signedBooking(kind, booking.side, booking.amount_cents);
    documents.set(key, doc);
  }
  return [...documents.values()].map((doc) => ({
    ...doc,
    key: accountingDocumentKey(doc),
    directions: bookingDirections(doc),
  }));
}
type Item = z.output<typeof item>;
type FrozenRef = Pick<Item, 'kind' | 'source_id' | 'is_reversal' | 'document_number' | 'document_date'>;
type FrozenDocument = FrozenRef & {
  partner: Omit<z.output<typeof partner>, keyof typeof link>;
  sum_cents: number;
  bookings: Omit<Item, keyof FrozenRef | keyof typeof link | 'position' | 'account_number'>[];
};
export type HandoverDetail = Omit<
  Batch,
  'organization_id' | 'items' | 'partners' | 'events' | 'mapping' | 'mapping_id'
> & {
  canDownload: boolean;
  controls: NonNullable<Batch['totals']['customer_invoice']>;
  documents: ReturnType<typeof frozenDocuments>;
  events: Omit<Batch['events'][number], keyof typeof link>[];
  allowedAnswers: (typeof answers)[State];
};

/** Only saved display values leave the server. Resolve replacement links through the month list. */
export function parseHandoverDetail(
  answer: unknown,
  target: { organizationId: string; exportId: string; month: string },
): HandoverDetail {
  const parsed = detail.safeParse(answer);
  if (!parsed.success) throw new Error(invalid);
  const batch = parsed.data;
  const { organization_id, items, partners, events, mapping, mapping_id, ...header } = batch;
  if (
    items.length > 99_999 ||
    organization_id !== target.organizationId ||
    header.id !== target.exportId ||
    header.period_from.slice(0, 7) !== target.month ||
    mapping.id !== mapping_id ||
    mapping.organization_id !== organization_id ||
    !validHistory(batch) ||
    [partners, events].some((rows) =>
      rows.some((row) => row.organization_id !== organization_id || row.export_id !== batch.id),
    )
  )
    throw new Error(invalid);
  const documents = frozenDocuments(batch);
  if (!totalsMatch(batch, documents)) throw new Error(invalid);
  const controls = Object.values(batch.totals).reduce((a, b) => ({
    documents: a.documents + b.documents,
    bookings: a.bookings + b.bookings,
    debit_cents: a.debit_cents + b.debit_cents,
    credit_cents: a.credit_cents + b.credit_cents,
    open_change_cents: a.open_change_cents + b.open_change_cents,
  }));
  return {
    ...header,
    canDownload: batch.covered_kinds.every((kind) => kind === 'customer_invoice'),
    controls,
    documents,
    events: events.map(({ state, created_at, reason, actor_name }) => ({
      state,
      created_at,
      reason,
      actor_name,
    })),
    allowedAnswers: answers[batch.state],
  };
}
