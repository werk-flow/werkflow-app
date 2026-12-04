import type { PriceQuantity } from '@/lib/inventory/line-amount';
import { isInventoryUnitCode } from '@/lib/inventory/units';
import {
  emptyLine,
  parsePricedLine,
  percentInput,
  quantityInput,
  type DraftLineForm,
} from '@/lib/invoices/draft-form';
import type { OfferCatalogLine } from '@/lib/invoices/line-sources';
import { centsToEuroInput, MAX_PRICE_CENTS, parseEuroCents } from '@/lib/price-catalog/money';
import { MAX_ADJUSTMENT_HUNDREDTHS, offerAmounts, type OfferAmounts } from './amounts';
import {
  lineCostCents,
  markupPriceCents,
  MAX_COST_CENTS,
  MAX_MARKUP_TENTHS,
  offerCalculation,
  type OfferCalculation,
} from './calculation';
import type { PriceSourceClaim } from '@/lib/price-catalog/customer-conditions';
import type { PackageInsert, PackageSource } from '@/lib/price-catalog/packages';
import type {
  OfferAdjustment,
  OfferCostedSection,
  OfferPosition,
  OfferPositionCost,
  OfferPositionType,
  OfferPriceSource,
  OfferSection,
} from './types';

// The content editor's text state and its parse into the Titel and
// Positionen the save sends. A priced position is read as an invoice line is
// (parsePricedLine) and needs a unit of the list; a text line needs only its
// Bezeichnung. A Position from an article or a Leistung keeps it as its
// source, and where its price came from until the office types another
// price or a markup sets one: then the price is „manuell“. A priced
// Position's cost is optional; a markup on it sets the price, and is neither
// kept nor checked by the save. Each refusal is a German sentence keyed by the
// control's id, so the editor marks the field and focuses the first
// (focusFirstInvalidField). The server parses the same limits again
// (action-schemas.ts). An Alternativposition holds its Position by the
// editor's key, so moving either keeps the pair; the parse names the place.
// A Nachlass or Zuschlag keeps its percentage, or its fixed amount in the
// price field with its own VAT rate.

export type PositionForm = DraftLineForm & {
  kind: OfferPosition['kind'];
  /** Net cost per `costPriceQuantity`, empty while the office knows none. */
  cost: string;
  costPriceQuantity: PriceQuantity;
  /** A markup in percent on the cost that set the price; cleared when the price is typed. */
  markup: string;
  /** Where the price came from; „manuell“ once the office types a price or a markup sets one. */
  priceSource: OfferPriceSource;
  /** The Paket version a priced Position was inserted from; it stays while the office edits the Position. */
  packageSource: PackageSource | null;
  positionType: OfferPositionType['kind'];
  /** The key of the Position an Alternativposition stands for; null until the office picks one. */
  alternativeTo: string | null;
  /** A Nachlass's or Zuschlag's direction and what it is of; its percentage as typed, „3“ or „2,5“. */
  adjustment: OfferAdjustment['direction'];
  adjustmentScope: OfferAdjustment['scope'];
  percent: string;
};

export type PositionField =
  | 'name'
  | 'alternative'
  | 'quantity'
  | 'unit'
  | 'price'
  | 'cost'
  | 'markup'
  | 'percent';
export type SectionForm = { key: string; title: string; positions: PositionForm[] };

export type ParsedContent =
  | { ok: true; sections: OfferSection[] }
  | { ok: false; errors: Record<string, string> };

/** A priced or text line's Nachlass fields, which a new Nachlass starts with. */
const NO_ADJUSTMENT: Pick<PositionForm, 'adjustment' | 'adjustmentScope' | 'percent'> = {
  adjustment: 'rabatt',
  adjustmentScope: 'titel',
  percent: '',
};

/** The control id of a Titel's field, or of a field of one of its positions. */
export function contentFieldId(
  sectionIndex: number,
  field: 'title' | { position: number; field: PositionField },
): string {
  return typeof field === 'string'
    ? `offer-section-${sectionIndex}-title`
    : `offer-section-${sectionIndex}-position-${field.position}-${field.field}`;
}

/** The editor's text state of a stored content; `keyPrefix` names one load of it. */
export function contentFormOf(sections: readonly OfferCostedSection[], keyPrefix = 'stored'): SectionForm[] {
  return sections.map((section, sectionIndex) => ({
    key: `${keyPrefix}-${sectionIndex}`,
    title: section.title,
    positions: section.positions.map((position, positionIndex) => {
      const keyAt = (index: number) => `${keyPrefix}-${sectionIndex}-${index}`;
      const key = keyAt(positionIndex);
      if (position.kind === 'text') {
        return { ...emptyPosition(key, 'text'), name: position.name, description: position.description };
      }
      if (position.kind === 'adjustment') return adjustmentForm(key, position);
      return {
        ...costFields(position.cost, position.priceQuantity),
        key,
        kind: 'free',
        name: position.name,
        description: position.description,
        quantity: quantityInput(position.quantity),
        unit: position.unit,
        price: centsToEuroInput(position.unitPriceCents),
        priceQuantity: position.priceQuantity,
        taxRateBasisPoints: position.taxRateBasisPoints,
        source: position.source,
        priceSource: position.priceSource,
        packageSource: position.packageSource,
        positionType: position.positionType.kind,
        alternativeTo:
          position.positionType.kind === 'alternative'
            ? keyAt(position.positionType.alternativeTo - 1)
            : null,
        ...NO_ADJUSTMENT,
      };
    }),
  }));
}

function costFields(cost: OfferPositionCost | null, priceQuantity: PriceQuantity) {
  return {
    cost: cost ? centsToEuroInput(cost.amountCents) : '',
    // A typed cost is stated per the Position's own price quantity.
    costPriceQuantity: cost?.priceQuantity ?? priceQuantity,
    markup: '',
  };
}

/**
 * A new position of a kind: a free one starts as one piece at the standard
 * rate, a Nachlass as a percentage of its Titel.
 */
export function emptyPosition(key: string, kind: OfferPosition['kind']): PositionForm {
  const line = emptyLine(key);
  return {
    ...line,
    kind,
    ...(kind === 'adjustment' && { name: ADJUSTMENT_NAMES.rabatt }),
    ...costFields(null, line.priceQuantity),
    priceSource: { kind: 'manuell' },
    packageSource: null,
    positionType: 'normal',
    alternativeTo: null,
    ...NO_ADJUSTMENT,
  };
}

/** The Bezeichnung a new Nachlass or Zuschlag starts with. */
const ADJUSTMENT_NAMES: Record<OfferAdjustment['direction'], string> = {
  rabatt: 'Nachlass',
  zuschlag: 'Zuschlag',
};

function adjustmentForm(key: string, position: Extract<OfferPosition, { kind: 'adjustment' }>): PositionForm {
  const { adjustment } = position;
  return {
    ...emptyPosition(key, 'adjustment'),
    name: position.name,
    description: position.description,
    adjustment: adjustment.direction,
    adjustmentScope: adjustment.scope,
    ...(adjustment.scope === 'betrag'
      ? { price: centsToEuroInput(adjustment.amountCents), taxRateBasisPoints: adjustment.taxRateBasisPoints }
      : { percent: percentInput(adjustment.percentHundredths) }),
  };
}

/**
 * The Nachlass turned into a Zuschlag or back: a Bezeichnung still at the
 * other's default follows.
 */
export function withAdjustmentDirection(
  position: PositionForm,
  direction: OfferAdjustment['direction'],
): PositionForm {
  const other = ADJUSTMENT_NAMES[position.adjustment];
  const name = position.name.trim() === other ? ADJUSTMENT_NAMES[direction] : position.name;
  return { ...position, adjustment: direction, name };
}

/** „3“, „2,5“ or „2,25“ percent → hundredths of a percent, from 0,01 to 100; null for anything else. */
export function parsePercentHundredths(text: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(text.trim().replace(/\s*%$/, ''));
  if (!match) return null;
  const hundredths = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return hundredths >= 1 && hundredths <= MAX_ADJUSTMENT_HUNDREDTHS ? hundredths : null;
}

/** A Nachlass or Zuschlag as typed, or null with a sentence on the field at fault. */
function parseAdjustment(
  position: PositionForm,
  fieldId: (field: PositionField) => string,
  errors: Record<string, string>,
): OfferAdjustment | null {
  const direction = position.adjustment;
  if (position.adjustmentScope === 'betrag') {
    const amountCents = parseEuroCents(position.price);
    if (typeof amountCents === 'number' && amountCents > 0) {
      return { direction, scope: 'betrag', amountCents, taxRateBasisPoints: position.taxRateBasisPoints };
    }
    errors[fieldId('price')] = 'Gib den Betrag netto an, zum Beispiel 50,00, bis 1.000.000 €.';
    return null;
  }
  const percentHundredths = parsePercentHundredths(position.percent);
  if (percentHundredths !== null) return { direction, scope: position.adjustmentScope, percentHundredths };
  errors[fieldId('percent')] = 'Gib den Prozentsatz von 0,01 bis 100 an, zum Beispiel 3 oder 2,5.';
  return null;
}

/**
 * A new Position from an article or a Leistung as the server read it
 * (readOfferArticleLine, readOfferLeistungLine): one unit at the price the
 * customer's conditions or the list set, with its cost, all editable. A unit
 * outside the list stays empty, so the office picks one before the save.
 */
export function catalogPositionForm(key: string, line: OfferCatalogLine): PositionForm {
  return {
    // A cost is stated in the entry's unit: one outside the list leaves the cost to the office too.
    ...costFields(line.unit ? line.cost : null, line.priceQuantity),
    key,
    kind: 'free',
    name: line.name,
    description: line.description,
    quantity: '1',
    unit: line.unit ?? '',
    price: centsToEuroInput(line.unitPriceCents),
    priceQuantity: line.priceQuantity,
    taxRateBasisPoints: line.taxRateBasisPoints,
    source: line.source,
    priceSource: line.priceSource,
    packageSource: null,
    positionType: 'normal',
    alternativeTo: null,
    ...NO_ADJUSTMENT,
  };
}

/**
 * The Positionen of a Paket the server priced (readOfferPackage), in its
 * order, each with the Paket's quantity and its version, all editable. A
 * catalog line takes a pick's values; a free line its own, at the manual
 * price. `keyOf` names the editor's key of the n-th line.
 */
export function packagePositionForms(
  insert: PackageInsert,
  keyOf: (index: number) => string,
): PositionForm[] {
  return insert.lines.map((entry, index) => {
    const key = keyOf(index);
    const quantity = quantityInput(entry.quantity);
    if (entry.kind === 'catalog') {
      return { ...catalogPositionForm(key, entry.line), quantity, packageSource: insert.source };
    }
    return {
      ...emptyPosition(key, 'free'),
      name: entry.name,
      description: entry.description,
      quantity,
      unit: entry.unit ?? '',
      price: centsToEuroInput(entry.unitPriceCents),
      taxRateBasisPoints: entry.taxRateBasisPoints,
      packageSource: insert.source,
    };
  });
}

/** The position with a price the office typed: its own, so the markup that set the last one no longer applies. */
export function withTypedPrice(position: PositionForm, price: string): PositionForm {
  return { ...position, price, markup: '', priceSource: { kind: 'manuell' } };
}

/** „25“ or „12,5“ percent → tenths of a percent, up to 999,9 %; null for anything else. */
function parseMarkupTenths(text: string): number | null {
  const match = /^(\d{1,3})(?:[.,](\d))?$/.exec(text.trim());
  if (!match) return null;
  const tenths = Number(match[1]) * 10 + Number(match[2] ?? '0');
  return tenths <= MAX_MARKUP_TENTHS ? tenths : null;
}

/**
 * The price a markup on the cost sets, by the shared line rule: null while
 * the markup or the cost does not read, `too_high` above a price's limit.
 */
function markupPrice(position: PositionForm): number | 'too_high' | null {
  const costCents = costCentsOf(position.cost);
  const markupTenths = parseMarkupTenths(position.markup);
  if (costCents === null || costCents === undefined || markupTenths === null) return null;
  try {
    const priceCents = markupPriceCents(
      { amountCents: costCents, priceQuantity: position.costPriceQuantity },
      position.priceQuantity,
      markupTenths,
    );
    return priceCents <= MAX_PRICE_CENTS ? priceCents : 'too_high';
  } catch (error) {
    if (error instanceof RangeError) return 'too_high';
    throw error;
  }
}

/**
 * The position after its cost or markup changed: a markup that reads on a
 * cost that reads sets the price, which is then „manuell“. Otherwise, and
 * above a price's limit, the price stays as it was.
 */
export function withCostOrMarkup(
  position: PositionForm,
  change: { cost: string } | { markup: string },
): PositionForm {
  const next = { ...position, ...change };
  const price = markupPrice(next);
  return typeof price === 'number'
    ? { ...next, price: centsToEuroInput(price), priceSource: { kind: 'manuell' } }
    : next;
}

/**
 * Why a typed markup sets no price, while the office types: it does not read,
 * there is no cost to put it on, or the price would exceed a price's limit.
 * Null when it applies or is empty. A markup is never saved, so it never
 * stops a save.
 */
export function markupSentence(position: PositionForm): string | null {
  if (!position.markup.trim()) return null;
  if (parseMarkupTenths(position.markup) === null) {
    return 'Gib den Aufschlag in Prozent von 0 bis 999,9 an, zum Beispiel 25 oder 12,5.';
  }
  if (costCentsOf(position.cost) === null) return 'Trag zuerst die Kosten ein.';
  return markupPrice(position) === 'too_high'
    ? 'Der Preis läge über 1.000.000 € je Preismenge. Der Preis bleibt, wie er ist.'
    : null;
}

/**
 * The position in another unit: a cost and a markup stated in the old unit no
 * longer apply, and the price is the office's own for the new one („manuell“).
 */
export function withUnit(position: PositionForm, unit: string): PositionForm {
  return unit === position.unit
    ? position
    : { ...position, unit, cost: '', markup: '', priceSource: { kind: 'manuell' } };
}

/** A typed cost per price quantity: any article price may stand in the cost store, up to a line's bound. */
function costCentsOf(text: string): number | null | undefined {
  return parseEuroCents(text, MAX_COST_CENTS);
}

const PRICED_FIELDS = ['name', 'alternative', 'quantity', 'unit', 'price', 'cost'] as const;

/** Whether a position of the editor counts in the sums: a normal priced one, which an Alternativposition can name. */
export function isNormalPricedForm(position: PositionForm): boolean {
  return position.kind === 'free' && position.positionType === 'normal';
}

/**
 * A priced position's type with the place of an Alternativposition's
 * Position in `positions`, its Titel; undefined with a sentence while that
 * Position is not a normal priced one of the Titel.
 */
function parsePositionType(
  position: PositionForm,
  positions: readonly PositionForm[],
  typeError: (sentence: string) => void,
): OfferPositionType | undefined {
  if (position.positionType !== 'alternative') return { kind: position.positionType };
  const index = positions.findIndex((candidate) => candidate.key === position.alternativeTo);
  const base = positions[index];
  if (!base || !isNormalPricedForm(base)) {
    typeError('Wähle die Position, statt der diese Alternative angeboten wird.');
    return undefined;
  }
  return { kind: 'alternative', alternativeTo: index + 1 };
}

/**
 * The cost of a priced position as typed: null when empty, undefined with a
 * sentence when it does not read or its line cost exceeds the line's bound.
 * `quantity` is the parsed quantity, null while it does not read.
 */
function parseCost(
  position: PositionForm,
  quantity: string | null,
  costError: (sentence: string) => void,
): OfferPositionCost | null | undefined {
  const amountCents = costCentsOf(position.cost);
  if (amountCents === undefined) {
    costError('Gib die Kosten netto an, zum Beispiel 48,20, oder lass das Feld leer.');
    return undefined;
  }
  if (amountCents === null) return null;
  const cost = { amountCents, priceQuantity: position.costPriceQuantity };
  try {
    if (quantity !== null) lineCostCents(quantity, cost);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    costError('Die Kosten dieser Position übersteigen zehn Milliarden Euro. Prüfe Menge und Kosten.');
    return undefined;
  }
  return cost;
}

/** What the save is told of a price source: a customer's condition by its id. */
function priceSourceClaim(priceSource: OfferPriceSource): PriceSourceClaim {
  if (priceSource.kind !== 'kundenkondition') return priceSource;
  return {
    kind: 'kundenkondition',
    conditionId: priceSource.condition.id,
    proof: priceSource.proof,
  };
}

function parsePosition(
  position: PositionForm,
  positions: readonly PositionForm[],
  fieldId: (field: PositionField) => string,
  errors: Record<string, string>,
): OfferPosition | null {
  if (position.kind === 'free') {
    const lineErrors: Record<string, string> = {};
    const positionType = parsePositionType(position, positions, (sentence) => {
      lineErrors[fieldId('alternative')] = sentence;
    });
    const values = parsePricedLine(position, fieldId, lineErrors);
    const unitKnown = isInventoryUnitCode(position.unit);
    if (!unitKnown) lineErrors[fieldId('unit')] = 'Wähle eine Einheit.';
    const cost = parseCost(position, values?.quantity ?? null, (sentence) => {
      lineErrors[fieldId('cost')] = sentence;
    });
    // In the order the fields show, so the first one at fault takes the focus.
    for (const field of PRICED_FIELDS) {
      const sentence = lineErrors[fieldId(field)];
      if (sentence) errors[fieldId(field)] = sentence;
    }
    // An offer's Position comes from the catalog only; a billing position names an invoice line's.
    const source =
      position.source && position.source.kind !== 'billing_position'
        ? { kind: position.source.kind, id: position.source.id }
        : null;
    return values && unitKnown && cost !== undefined && positionType
      ? {
          kind: 'free',
          ...values,
          positionType,
          source,
          cost,
          priceSource: priceSourceClaim(position.priceSource),
          packageSource: position.packageSource && { versionId: position.packageSource.versionId },
        }
      : null;
  }
  const name = position.name.trim();
  if (!name) errors[fieldId('name')] = 'Gib der Position eine Bezeichnung.';
  if (position.kind === 'adjustment') {
    const adjustment = parseAdjustment(position, fieldId, errors);
    return name && adjustment
      ? { kind: 'adjustment', name, description: position.description.trim(), adjustment }
      : null;
  }
  return name ? { kind: 'text', name, description: position.description.trim() } : null;
}

/** The Titel and Positionen of the editor's text, or a sentence per field at fault. */
export function parseContentForm(sections: readonly SectionForm[]): ParsedContent {
  const errors: Record<string, string> = {};
  const parsed = sections.map((section, sectionIndex) => {
    const title = section.title.trim();
    if (!title) errors[contentFieldId(sectionIndex, 'title')] = 'Gib dem Titel einen Namen.';
    const positions = section.positions.map((position, index) =>
      parsePosition(
        position,
        section.positions,
        (field) => contentFieldId(sectionIndex, { position: index, field }),
        errors,
      ),
    );
    return { title, positions: positions.filter((position) => position !== null) };
  });
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, sections: parsed };
}

/** How much one offer holds; the save's schema refuses the same limits (action-schemas.ts). */
export const OFFER_CONTENT_LIMITS = { sections: 100, positionsPerSection: 500, positions: 1000 } as const;

/**
 * Below Next's 1 MB body limit of a Server Action, with room for the request's
 * own fields: a larger content never reaches the server, so the editor says
 * what to shorten instead.
 */
const MAX_CONTENT_BYTES = 900_000;

/**
 * Whether the content fits one save, counted in UTF-8 bytes; the editor and the save's schema both ask.
 * A normal Position's type is left out of the count, so a draft that fit before the types still fits:
 * at most 1.000 of them add about 33 kB, inside the room the limit leaves below 1 MB.
 */
export function contentFitsOneSave(sections: readonly unknown[]): boolean {
  const counted = JSON.stringify(sections, (key, value: unknown) =>
    key === 'positionType' && isNormalType(value) ? undefined : value,
  );
  return new TextEncoder().encode(counted).length <= MAX_CONTENT_BYTES;
}

function isNormalType(value: unknown): boolean {
  return typeof value === 'object' && value !== null && 'kind' in value && value.kind === 'normal';
}

/**
 * The sentence for parsed content one save cannot take: more Titel or
 * Positionen than an offer holds, or more bytes than a Server Action carries.
 * Null when it fits.
 */
export function contentLimitSentence(sections: readonly OfferSection[]): string | null {
  if (sections.length > OFFER_CONTENT_LIMITS.sections) {
    return `Ein Angebot hat höchstens ${OFFER_CONTENT_LIMITS.sections} Titel. Fasse Titel zusammen.`;
  }
  if (sections.some((section) => section.positions.length > OFFER_CONTENT_LIMITS.positionsPerSection)) {
    return `Ein Titel hat höchstens ${OFFER_CONTENT_LIMITS.positionsPerSection} Positionen. Verteile sie auf mehrere Titel.`;
  }
  if (
    sections.reduce((count, section) => count + section.positions.length, 0) > OFFER_CONTENT_LIMITS.positions
  ) {
    return 'Ein Angebot hat höchstens 1.000 Positionen. Verteile sie auf mehrere Angebote.';
  }
  if (!contentFitsOneSave(sections)) {
    return 'Die Positionen sind zu lang für eine Speicherung. Kürze lange Beschreibungen.';
  }
  return null;
}

/**
 * The live amounts and calculation of the content as typed; null while a
 * position cannot be read or the line rule refuses it.
 */
export function liveContentFigures(
  sections: readonly SectionForm[],
): { amounts: OfferAmounts; calculation: OfferCalculation } | null {
  // A Titel without a name still adds up: only the positions decide the amounts.
  const named = sections.map((section) => ({ ...section, title: section.title.trim() || '-' }));
  const first = parseContentForm(named);
  // A cost still being typed, or one too high for its line, counts as none, so the sale amounts stand.
  const parsed = first.ok
    ? first
    : parseContentForm(
        named.map((section, sectionIndex) => ({
          ...section,
          positions: section.positions.map((position, index) => ({
            ...position,
            // A cost still being typed counts as none; an Alternativposition still without its Position stays outside the sums.
            ...(first.errors[contentFieldId(sectionIndex, { position: index, field: 'cost' })] && {
              cost: '',
            }),
            ...(first.errors[contentFieldId(sectionIndex, { position: index, field: 'alternative' })] && {
              positionType: 'bedarf' as const,
            }),
          })),
        })),
      );
  if (!parsed.ok) return null;
  try {
    const amounts = offerAmounts(parsed.sections);
    return { amounts, calculation: offerCalculation(parsed.sections, amounts) };
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}
