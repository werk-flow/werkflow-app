import 'server-only';

import { type ToolValue, recordText } from '@/lib/ai/context';
import { defineTool } from '@/lib/ai/tools/define-tool';
import { formatEuroCents, formatQuantity } from '@/lib/document-rendering/format';
import { INVENTORY_UNITS } from '@/lib/inventory/units';
import { readOffer, readOfferPage } from '@/lib/offers/reads';
import { OFFER_STATUS_LABELS, type OfferDetail } from '@/lib/offers/types';
import type { ActionContext } from '@/lib/org/action-context';
import { z } from '@/lib/zod';

/**
 * The UTF-8 bytes the Positionen of one answer take at most, and a
 * description's share, so a turn's next step stays under its result cap. The
 * offer page shows the rest.
 */
const LIMITS = { contentBytes: 12_000, descriptionCharacters: 300 } as const;

/** The offer the input names: the panel's offer by its id (B8), every other by its Angebotsnummer. */
async function namedOffer(
  ctx: ActionContext,
  nummer: string,
  subjectId: string | null,
): Promise<OfferDetail | null> {
  if (subjectId === nummer) return readOffer(ctx.orgId, subjectId);
  const page = await readOfferPage(ctx.orgId, { status: null, search: nummer, clientId: null, page: 1 });
  const match = page.entries.find((entry) => entry.offerNumber === nummer);
  return match ? readOffer(ctx.orgId, match.id) : null;
}

const unitLabel = (code: string): string =>
  INVENTORY_UNITS.find((unit) => unit.code === code)?.shortLabel ?? code;

/** One Position as the model reads it, numbered „Titel.Position“ as positionen_entwerfen keeps it. */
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
    if (!offer) return { status: 'ok', value: { angebot: null } };
    let bytesLeft = LIMITS.contentBytes;
    let gekuerzt = false;
    const titel = offer.sections.map((section, sectionIndex) => {
      const positionen: ToolValue[] = [];
      for (const [positionIndex, position] of section.positions.entries()) {
        const value = positionValue(position, `${sectionIndex + 1}.${positionIndex + 1}`);
        const bytes = Buffer.byteLength(JSON.stringify(value));
        gekuerzt ||= bytes > bytesLeft;
        if (gekuerzt) break;
        bytesLeft -= bytes;
        positionen.push(value);
      }
      return { nummer: sectionIndex + 1, titel: recordText(section.title), positionen };
    });
    return {
      status: 'ok',
      value: {
        angebot: {
          nummer: recordText(offer.offerNumber),
          titel: recordText(offer.title),
          status: OFFER_STATUS_LABELS[offer.status],
          kunde: recordText(offer.client.name),
          gueltigBis: offer.validUntil,
          inhalt: titel,
          inhaltGekuerzt: gekuerzt,
        },
      },
    };
  },
});
