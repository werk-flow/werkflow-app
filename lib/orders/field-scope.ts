import { INVENTORY_UNITS } from '@/lib/inventory/units';
import { z } from '@/lib/zod';
import type { FieldScopeLine, FieldScopeOrder } from './types';

// The scope a field worker and a project lead read of an order and its released
// changes: the answer of get_work_scope, which already holds no price column
// and no Nachlass, parsed into FieldScopeOrder. Every text the office wrote passes the same check
// here too: a text line about money and a Position named after money are left
// out, description lines about money are removed, and a Titel named
// after money shows only its number. The field sees what to do, never what it costs.

const scopeLineSchema = z.object({
  number: z.string().nullable(),
  kind: z.enum(['free', 'text']),
  name: z.string(),
  description: z.string(),
  quantity: z.string().nullable(),
  unitLabel: z.string().nullable(),
});

const lineSchema = z.discriminatedUnion('kind', [
  scopeLineSchema,
  z.object({ kind: z.literal('adjustment') }),
]);

const scopeSchema = z.array(
  z.object({
    offerNumber: z.string(),
    workKind: z.enum(['job', 'project']),
    change: z.literal(true).optional(),
    timeAndMaterial: z.literal(true).optional(),
    sections: z.array(z.object({ number: z.string(), title: z.string(), lines: z.array(lineSchema) })),
  }),
);

/**
 * Words and signs of a text about money, which the field never reads. „450,-“,
 * „450EUR“ and „85,00“ are amounts; „1,50 m“ is a measure. „Kosten“ counts as
 * a word or a word's end, so „Heizkostenverteiler“ stays.
 */
const PRICE_TEXT =
  /€|\beuro?\b|\d\s*euro?\b|\beuro?\s*\d|\d\s*,[-–]|preis|rabatt|nachlass|skonto|zahlung|zahlbar|netto|brutto|mwst|umsatzsteuer|\bkosten|kosten\b|betrag|zuschlag|stundensatz|stundenlohn|verrechnungssatz/i;

// A flat rate („45,00 pauschal“) names a price, never a measurement. Beside the
// inventory's units, a Nachweis names the settings a fitter reads on site
// („Vordruck auf 1,50 bar“, „Vorlauf 55,00 °C“).
const MEASUREMENT_UNITS = new Set<string>([
  ...INVENTORY_UNITS.filter((unit) => unit.code !== 'flat_rate').flatMap((unit) => [
    unit.code,
    unit.label.toLowerCase(),
    unit.shortLabel.toLowerCase(),
  ]),
  ...['bar', 'mbar', 'pa', 'hpa', 'kpa', 'mm', 'cm', 'kw', 'kwh', 'w', 'v', 'hz', 'grad', '°c', 'k', 'min'],
]);

function hasPriceText(text: string): boolean {
  if (PRICE_TEXT.test(text)) return true;
  return [...text.matchAll(/\d+,\d{2}(?!\d)/g)].some((amount) => {
    const following = text.slice(amount.index + amount[0].length);
    // The unit stands on the amount's own line: a word on the next line is no unit.
    const unit = /^[ \t\u00a0\u202f]*([\p{L}\p{N}_°]+)/u.exec(following)?.[1];
    return unit === undefined || !MEASUREMENT_UNITS.has(unit.toLowerCase());
  });
}

function fieldLine(line: z.infer<typeof lineSchema>): FieldScopeLine[] {
  if (line.kind === 'adjustment') return [];
  const description = line.description
    .split(/\r\n|[\n\r\u2028\u2029]/)
    .filter((text, index, texts) => {
      if (hasPriceText(text)) return false;
      const previous = texts[index - 1];
      const next = texts[index + 1];
      // Keep the existing price rule's matches across line breaks, such as „450\n,-“.
      if (previous !== undefined && !hasPriceText(previous) && hasPriceText(`${previous}\n${text}`))
        return false;
      if (next !== undefined && !hasPriceText(next) && hasPriceText(`${text}\n${next}`)) return false;
      // A standalone amount beside a price label belongs to that price entry.
      return !(
        /^\s*[+-]?\d[\d.,]*\s*$/.test(text) &&
        [previous, next].some((neighbor) => neighbor !== undefined && hasPriceText(neighbor))
      );
    })
    .join('\n');
  if (
    hasPriceText(line.name) ||
    (line.kind === 'text' && description.trim() === '' && hasPriceText(line.description))
  )
    return [];
  if (line.kind === 'text') return [{ kind: 'text', name: line.name, description }];
  if (line.number === null || line.quantity === null || line.unitLabel === null) return [];
  return [
    {
      kind: 'position',
      number: line.number,
      name: line.name,
      description,
      quantity: line.quantity,
      unitLabel: line.unitLabel,
    },
  ];
}

/** The orders get_work_scope answered, as the field reads them. Throws on a malformed answer. */
export function fieldScopeFrom(data: unknown): FieldScopeOrder[] {
  const parsed = scopeSchema.safeParse(data);
  if (!parsed.success) throw new Error('work_scope_read_failed');
  return parsed.data.map((order) => ({
    offerNumber: order.offerNumber,
    workKind: order.workKind,
    change: order.change === true,
    timeAndMaterial: order.timeAndMaterial === true,
    sections: order.sections
      .map((section) => ({
        number: section.number,
        title: hasPriceText(section.title) ? `Titel ${section.number}` : section.title,
        lines: section.lines.flatMap(fieldLine),
      }))
      .filter((section) => section.lines.length > 0),
  }));
}
