import 'server-only';

import { createHash } from 'node:crypto';

import type { ToolValue } from '@/lib/ai/context';
import { readAiDraftOfCall, readThreadDraft } from '@/lib/ai/drafts';
import { offerLineReferences } from '@/lib/ai/offer-references';
import { type AiToolResult, defineTool } from '@/lib/ai/tools/define-tool';
import { quantityInput } from '@/lib/invoices/draft-form';
import type { InvoiceLineSourceRef } from '@/lib/invoices/line-sources';
import { writeOfferContent } from '@/lib/offers/content-writes';
import {
  catalogPositionForm,
  contentFormOf,
  emptyPosition,
  parseContentForm,
  type PositionForm,
  type SectionForm,
} from '@/lib/offers/content-form';
import { positionNumbers } from '@/lib/offers/numbering';
import { readOfferWithRevisions } from '@/lib/offers/reads';
import type { OfferSection } from '@/lib/offers/types';
import type { ActionContext } from '@/lib/org/action-context';
import { provenOfferCatalogLine, readCatalogLineAs } from '@/lib/price-catalog/catalog-lines';
import { centsToEuroInput } from '@/lib/price-catalog/money';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// WerkFlow KI's draft of an offer's Titel and Positionen (werk-flow/werkflow-planning#541):
// written into the offer the panel names, onto the content version its editor
// loaded, through the editor's write function, which records where the draft
// came from. The model names what to offer, never a price: a Leistung or an
// article is priced by the catalog line reader with the customer's conditions,
// a free Position goes in at 0 € for the office to price, and an existing
// Position keeps its own price. No key sets a discount, an alternative or a
// recipient, and nothing is sent.

/** Positionen per draft, so one call's catalog reads and its answer stay bounded. */
const MAX_POSITIONS = 60;
/** Catalog reads that run at once. */
const READ_BATCH = 10;

/** „1“, „2,5“ or „0.75“: a positive quantity with at most three decimals. */
const menge = z
  .string()
  .trim()
  .max(12)
  .regex(/^\d+([.,]\d{1,3})?$/)
  .refine((value) => Number(value.replace(',', '.')) > 0);

/** The units a free Position takes: the common ones, so the tool's definition stays small. */
const FREE_UNITS = ['piece', 'meter', 'square_meter', 'hour', 'day', 'flat_rate', 'set'] as const;

const position = z.union([
  z.strictObject({ art: z.enum(['leistung', 'artikel']), id: uuidSchema, menge }),
  z.strictObject({
    art: z.literal('frei'),
    name: z.string().trim().min(1).max(200),
    beschreibung: z.string().trim().max(2000).optional(),
    menge,
    einheit: z.enum(FREE_UNITS),
  }),
  z.strictObject({
    art: z.literal('bestehend'),
    nummer: z
      .string()
      .trim()
      .max(7)
      .regex(/^\d+\.t?\d+$/),
    menge: menge.optional(),
  }),
]);
type DraftPosition = z.infer<typeof position>;

const input = z.strictObject({
  titel: z
    .array(
      z.strictObject({
        titel: z.string().trim().min(1).max(200),
        positionen: z.array(position).min(1).max(MAX_POSITIONS),
      }),
    )
    .min(1)
    .max(20)
    .refine(
      (sections) => sections.reduce((sum, section) => sum + section.positionen.length, 0) <= MAX_POSITIONS,
    ),
});

/** The tool call's attempt key: one UUID per call row, so a repeat of the call answers the first save. */
function draftAttemptKey(callKey: string): string {
  const hex = createHash('sha256').update(`positionen_entwerfen:${callKey}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

const refuseDraft = (message: string): AiToolResult => ({ status: 'refused', message });

const CATALOG_REFUSALS: Readonly<Record<string, string>> = {
  source_not_found: 'gibt es nicht',
  source_archived: 'ist archiviert',
  source_unpriced: 'hat heute keinen Verkaufspreis',
  source_tax_rate_unsupported: 'hat einen Steuersatz, den ein Angebot nicht kennt',
};

/** A Leistung or an article as a new Position, priced by the catalog line reader for this offer. */
async function catalogForm(
  ctx: ActionContext,
  offerId: string,
  ref: InvoiceLineSourceRef,
  key: string,
  quantity: string,
): Promise<PositionForm | AiToolResult> {
  const read = await readCatalogLineAs(ctx, ref, 'ask', 'positionenEntwerfen', offerId);
  const what = ref.kind === 'leistung' ? 'Die Leistung' : 'Der Artikel';
  if (!read.success) {
    const reason = CATALOG_REFUSALS[read.error];
    return reason ? refuseDraft(`${what} ${ref.id} ${reason}.`) : { status: 'failed' };
  }
  if (!read.line.unit)
    return refuseDraft(`${what} ${ref.id} hat keine Einheit der Liste; leg die Position von Hand an.`);
  const line = provenOfferCatalogLine(read.line, { organizationId: ctx.orgId, offerId, ref });
  return { ...catalogPositionForm(key, line), quantity };
}

/** A free Position at 0 €: its price is the office's to enter. */
function freeForm(
  entry: Extract<DraftPosition, { art: 'frei' }>,
  key: string,
  quantity: string,
): PositionForm {
  return {
    ...emptyPosition(key, 'free'),
    name: entry.name,
    description: entry.beschreibung ?? '',
    quantity,
    unit: entry.einheit,
    price: centsToEuroInput(0),
  };
}

const isRefusal = (value: PositionForm | AiToolResult): value is AiToolResult => 'status' in value;

/** One Position of the draft as the editor's form holds it, or why it cannot be one. */
async function positionForm(
  ctx: ActionContext,
  offerId: string,
  stored: readonly SectionForm[],
  entry: DraftPosition,
  key: string,
): Promise<PositionForm | AiToolResult> {
  const quantity = entry.menge === undefined ? undefined : quantityInput(entry.menge.replace(',', '.'));
  if (entry.art === 'bestehend') {
    // The reference angebot_lesen returns: the printed number of a priced line, „1.t1“ of a text line.
    const [section = ''] = entry.nummer.split('.');
    const positions = stored[Number(section) - 1]?.positions ?? [];
    const kept = positions[offerLineReferences(section, positions).indexOf(entry.nummer)];
    if (!kept) return refuseDraft(`Die Position ${entry.nummer} gibt es nicht.`);
    // An existing Position keeps its price, cost and source; only a priced one takes a new quantity.
    return { ...kept, key, ...(quantity !== undefined && kept.kind === 'free' ? { quantity } : {}) };
  }
  if (entry.art === 'frei') return freeForm(entry, key, quantity ?? '1');
  // The readers answer ids in lower case; a model may write one in upper case.
  const ref: InvoiceLineSourceRef = {
    kind: entry.art === 'leistung' ? 'leistung' : 'article',
    id: entry.id.toLowerCase(),
  };
  return catalogForm(ctx, offerId, ref, key, quantity ?? '1');
}

/**
 * The bytes a draft's receipt takes at most: its keys and up to 60 numbers
 * twice. A draft saves only while the turn's results have this room left, so
 * a saved draft never reaches the model as refused.
 */
const RECEIPT_BYTES = 2_000;

/**
 * What the model reads of a saved draft: its version and the free Positionen
 * it added, which went in at 0 €, numbered as the editor prints them. A kept
 * line keeps the office's price, 0 € too.
 */
function savedValue(
  sections: readonly OfferSection[],
  drafted: z.infer<typeof input>['titel'],
  contentVersion: number,
): ToolValue {
  // The saved Titel hold the draft's lines one for one, in its order.
  const preisFehlt = drafted.flatMap((section, sectionIndex) => {
    const numbers = positionNumbers(String(sectionIndex + 1), sections[sectionIndex]?.positions ?? []);
    return section.positionen.flatMap((entry, positionIndex) =>
      entry.art === 'frei' ? [numbers[positionIndex] ?? ''] : [],
    );
  });
  const positionen = sections.reduce((sum, section) => sum + section.positions.length, 0);
  return { gespeichert: true, inhaltsversion: contentVersion, positionen, preisFehlt };
}

/** The turn a tool call's row belongs to: its key up to `:tool:` (lib/ai/tools/tool-calls.ts). */
const turnOf = (callKey: string): string => callKey.slice(0, callKey.lastIndexOf(':tool:'));

/**
 * The content version a draft writes onto. The page holds its refresh while
 * the panel is open, so a later message names the version the editor loaded
 * before this thread's first draft: the offer at this thread's own newer
 * draft from an earlier message is the base then. A save by a person since, or
 * another draft of the same message, which the model wrote against the older
 * content, still refuses.
 */
async function draftBaseVersion(
  ctx: ActionContext,
  run: { threadId: string; callKey: string },
  offer: { id: string; contentVersion: number },
  loaded: number,
): Promise<number> {
  const threadDraft = await readThreadDraft(ctx.orgId, run.threadId, 'offer', offer.id);
  return threadDraft !== null &&
    threadDraft.version > loaded &&
    offer.contentVersion === threadDraft.version &&
    turnOf(threadDraft.itemKey) !== turnOf(run.callKey)
    ? threadDraft.version
    : loaded;
}

/** What the model reads when the save refused the draft. */
function draftSaveRefusal(error: string): AiToolResult {
  if (error === 'offer_changed')
    return refuseDraft('Das Angebot wurde inzwischen geändert. Lade es neu und frag noch einmal.');
  if (error === 'offer_not_editable') return refuseDraft('Nur ein Angebot im Entwurf lässt sich ändern.');
  if (error === 'invalid_input')
    return refuseDraft('Eine Position lässt sich so nicht speichern. Prüfe Mengen und Einheiten.');
  return { status: error === 'not_authorized' ? 'refused' : 'failed' };
}

export const positionenEntwerfen = defineTool({
  name: 'positionen_entwerfen',
  label: 'Titel und Positionen entwerfen',
  doing: () => 'Entwirft Titel und Positionen',
  description:
    'Ersetzt Titel und Positionen des geöffneten Angebots durch einen KI-Entwurf. leistung/artikel: id aus preise_lesen; frei: 0 €, den Preis trägt das Büro ein; bestehend: Nummer aus angebot_lesen. Preise setzt WerkFlow.',
  input,
  roles: ['admin', 'buero'],
  control: 'draft',
  audit: 'domain_history',
  idempotency: 'call_key',
  dataClasses: ['commercial', 'price'],
  writesMemory: false,
  async execute(values, ctx, run) {
    const subject = run.subject?.kind === 'angebot' ? run.subject : null;
    if (!subject) return refuseDraft('Öffne das Angebot und starte dort „Mit KI erstellen“.');
    if (subject.version === undefined)
      return refuseDraft('Das Angebot hat ungespeicherte Änderungen. Speichere sie zuerst.');
    // A repeat of this call answers its first save, before today's prices or content could differ.
    const drafted = await readAiDraftOfCall(ctx.orgId, run.threadId, run.callKey);
    if (drafted && drafted.objectId !== subject.id) return { status: 'failed' };
    if (drafted) return { status: 'ok', value: { gespeichert: true, inhaltsversion: drafted.version } };
    const page = await readOfferWithRevisions(ctx.orgId, subject.id);
    if (!page) return refuseDraft('Dieses Angebot gibt es nicht.');
    const { offer } = page;
    const draftBase = await draftBaseVersion(ctx, run, offer, subject.version);
    if (offer.status !== 'entwurf') return refuseDraft('Nur ein Angebot im Entwurf lässt sich ändern.');
    // A discount, a surcharge or an alternative is the office's: a draft would drop or move it.
    const officeOnly = offer.sections.some((section) =>
      section.positions.some(
        (entry) =>
          entry.kind === 'adjustment' || (entry.kind === 'free' && entry.positionType.kind !== 'normal'),
      ),
    );
    if (officeOnly)
      return refuseDraft(
        'Das Angebot hat Nachlässe, Zuschläge, Bedarfs- oder Alternativpositionen. Ändere es von Hand.',
      );
    const stored = contentFormOf(offer.sections, 'stored');

    const entries = values.titel.flatMap((section, sectionIndex) =>
      section.positionen.map((entry, positionIndex) => ({
        entry,
        key: `ki-${sectionIndex}-${positionIndex}`,
      })),
    );
    const forms = new Map<string, PositionForm>();
    for (let start = 0; start < entries.length; start += READ_BATCH) {
      const read = await Promise.all(
        entries.slice(start, start + READ_BATCH).map(async ({ entry, key }) => {
          const form = await positionForm(ctx, offer.id, stored, entry, key);
          return [key, form] as const;
        }),
      );
      run.progress();
      for (const [key, form] of read) {
        if (isRefusal(form)) return form;
        forms.set(key, form);
      }
    }

    const sections: SectionForm[] = values.titel.map((section, sectionIndex) => ({
      key: `ki-${sectionIndex}`,
      title: section.titel,
      positions: section.positionen.flatMap((_, positionIndex) => {
        const form = forms.get(`ki-${sectionIndex}-${positionIndex}`);
        return form ? [form] : [];
      }),
    }));
    const parsed = parseContentForm(sections);
    if (!parsed.ok)
      return refuseDraft('Eine Position lässt sich so nicht speichern. Prüfe Mengen und Einheiten.');
    if (run.remainingResultBytes() < RECEIPT_BYTES)
      return refuseDraft(
        'Diese Antwort hat keinen Platz mehr für den Entwurf. Frag in einer neuen Nachricht.',
      );
    // A stop, a switched-off organization or a lowered role during the catalog reads writes nothing.
    if (!(await run.admit())) return { status: 'failed' };
    const saved = await writeOfferContent(
      ctx,
      {
        offerId: offer.id,
        expectedContentVersion: draftBase,
        attemptKey: draftAttemptKey(run.callKey),
        sections: parsed.sections,
      },
      { threadId: run.threadId, itemKey: run.callKey },
    );
    if (!saved.success) return draftSaveRefusal(saved.error);
    return { status: 'ok', value: savedValue(parsed.sections, values.titel, saved.contentVersion) };
  },
});
