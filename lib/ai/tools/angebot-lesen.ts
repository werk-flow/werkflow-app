import 'server-only';

import { type ToolValue, recordText, toolResultBytes } from '@/lib/ai/context';
import { offerLineReferences } from '@/lib/ai/offer-references';
import { defineTool } from '@/lib/ai/tools/define-tool';
import { namedDoing, NOTHING_FOUND, recordLine } from '@/lib/ai/tools/tool-lines';
import { offerDetailHref } from '@/lib/requests/types';
import { formatEuroCents, formatQuantity } from '@/lib/document-rendering/format';
import { INVENTORY_UNITS } from '@/lib/inventory/units';
import { readOffer } from '@/lib/offers/reads';
import { OFFER_STATUS_LABELS, type OfferDetail } from '@/lib/offers/types';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { z } from '@/lib/zod';

/**
 * The bytes one answer takes at most, as the model reads it, and a
 * description's share, so the turn's results stay under their cap. The offer
 * page shows the rest.
 */
const LIMITS = { answerBytes: 14_000, descriptionCharacters: 300 } as const;

/** The offer the input names: the panel's offer by its id (B8), every other by its Angebotsnummer. */
async function namedOffer(
  ctx: ActionContext,
  nummer: string,
  subjectId: string | null,
): Promise<OfferDetail | null> {
  if (subjectId === nummer) return readOffer(ctx.orgId, subjectId);
  // Angebotsnummern are upper case (ANG-2026-001) and unique in the organization.
  const { data, error } = await createSupabaseAdminClient()
    .from('offers')
    .select('id')
    .eq('organization_id', ctx.orgId)
    .eq('offer_number', nummer.toUpperCase())
    .maybeSingle();
  if (error) throw new Error('offer_number_read_failed');
  return data ? readOffer(ctx.orgId, data.id) : null;
}

const unitLabel = (code: string): string =>
  INVENTORY_UNITS.find((unit) => unit.code === code)?.shortLabel ?? code;

/** One line as the model reads it, under the reference positionen_entwerfen keeps it by (offerLineReferences). */
function positionValue(
  position: OfferDetail['sections'][number]['positions'][number],
  nummer: string,
): Record<string, ToolValue> {
  const text = {
    nummer,
    name: recordText(position.name),
    beschreibung: recordText(position.description.slice(0, LIMITS.descriptionCharacters)),
  };
  if (position.kind === 'text') return { ...text, art: 'text' };
  if (position.kind === 'adjustment')
    return { ...text, art: position.adjustment.direction === 'rabatt' ? 'nachlass' : 'zuschlag' };
  return {
    ...text,
    art: position.source?.kind === 'leistung' ? 'leistung' : position.source ? 'artikel' : 'frei',
    typ: position.positionType.kind,
    menge: formatQuantity(position.quantity),
    einheit: unitLabel(position.unit),
    einzelpreisNetto: formatEuroCents(position.unitPriceCents),
    preismenge: position.priceQuantity,
  };
}

/**
 * One offer through the reader of `/angebote/[offerId]` without its costs:
 * header facts and its Titel with their Positionen, until the byte cap.
 * `defineTool` refuses every role but Admin and Büro first, as the page does.
 */
export const angebotLesen = defineTool({
  name: 'angebot_lesen',
  label: 'Angebot lesen',
  doing: (input) => namedDoing(input.nummer, (nummer) => `Liest Angebot ${nummer}`, 'Liest das Angebot'),
  description:
    'Liest ein Angebot nach Angebotsnummer: Status, Kunde, Titel und Positionen mit Nummer, Art, Menge, Einheit und Nettopreis.',
  input: z.strictObject({
    nummer: z.string().trim().min(1).max(100).describe('Angebotsnummer'),
  }),
  roles: ['admin', 'buero'],
  control: 'read',
  audit: 'ledger',
  idempotency: 'not_needed',
  dataClasses: ['commercial', 'customer', 'price'],
  writesMemory: false,
  async execute(input, ctx, run) {
    const subjectId = run.subject?.kind === 'angebot' ? run.subject.id : null;
    const offer = await namedOffer(ctx, input.nummer, subjectId);
    if (!offer) return { status: 'ok', value: { angebot: null }, shown: NOTHING_FOUND };
    const header = {
      nummer: recordText(offer.offerNumber),
      titel: recordText(offer.title),
      status: OFFER_STATUS_LABELS[offer.status],
      kunde: recordText(offer.client.name),
      gueltigBis: offer.validUntil,
      // The work it was written for, such as „Anfrage A-12 · Heizung“: anfrage_lesen reads an Anfrage by that number.
      bezug: recordText(offer.work?.label ?? null),
    };
    const cap = Math.min(LIMITS.answerBytes, run.remainingResultBytes());
    const answer = (inhalt: readonly ToolValue[], gekuerzt: boolean) => ({
      angebot: { ...header, inhalt, inhaltGekuerzt: gekuerzt },
    });
    // The answer's exact bytes as it grows: each Titel and Position adds itself and, after the first, a comma.
    let bytes = toolResultBytes(answer([], false));
    let gekuerzt = false;
    const fits = (value: ToolValue, first: boolean): boolean => {
      const added = toolResultBytes(value) + (first ? 0 : 1);
      gekuerzt ||= bytes + added > cap;
      if (!gekuerzt) bytes += added;
      return !gekuerzt;
    };
    const inhalt: ToolValue[] = [];
    for (const [sectionIndex, section] of offer.sections.entries()) {
      const positionen: ToolValue[] = [];
      const titel = { nummer: sectionIndex + 1, titel: recordText(section.title), positionen };
      if (!fits(titel, inhalt.length === 0)) break;
      inhalt.push(titel);
      const references = offerLineReferences(String(sectionIndex + 1), section.positions);
      for (const [positionIndex, position] of section.positions.entries()) {
        const value = positionValue(position, references[positionIndex] ?? '');
        if (!fits(value, positionen.length === 0)) break;
        positionen.push(value);
      }
      if (gekuerzt) break;
    }
    return {
      status: 'ok',
      value: answer(inhalt, gekuerzt),
      shown: recordLine(
        'Angebot',
        { number: offer.offerNumber, title: offer.title },
        offerDetailHref(offer.id),
      ),
    };
  },
});
