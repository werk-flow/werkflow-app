import { describe, expect, test } from 'bun:test';
import { fieldScopeFrom } from './field-scope';
import type { FieldScopeOrder } from './types';

// The keys of a type and of every object type inside it.
type DeepKeys<T> = T extends readonly (infer Item)[]
  ? DeepKeys<Item>
  : T extends object
    ? { [Key in keyof T]-?: Key | DeepKeys<T[Key]> }[keyof T]
    : never;
type MoneyWord =
  | 'cent'
  | 'price'
  | 'cost'
  | 'discount'
  | 'total'
  | 'amount'
  | 'margin'
  | 'tax'
  | 'gross'
  | 'net';
type MoneyKey = `${string}${MoneyWord | Capitalize<MoneyWord>}${string}` | MoneyWord;

describe('the field scope of an order', () => {
  test('its type holds no price, cost, discount or total at any depth', () => {
    const moneyKeys: [Extract<DeepKeys<FieldScopeOrder>, MoneyKey>] extends [never] ? true : false = true;
    const line: FieldScopeOrder['sections'][number]['lines'][number] = {
      kind: 'position',
      number: '1.1',
      name: 'Gas-Brennwerttherme',
      description: '',
      quantity: '1.000',
      unitLabel: 'Stk.',
      // @ts-expect-error A scope line has no field for its price.
      amountCents: 489000,
    };
    expect(moneyKeys).toBe(true);
    expect(line.kind).toBe('position');
  });

  test('keeps text, quantity and unit, and leaves out text lines about prices and empty Titel', () => {
    const position = { kind: 'free', description: '', quantity: '12.500', unitLabel: 'm' };
    const text = { kind: 'text', number: null, quantity: null, unitLabel: null, description: '' };
    expect(
      fieldScopeFrom([
        {
          offerNumber: 'ANG-2026-014',
          workKind: 'job',
          sections: [
            {
              number: '1',
              title: 'Wärmeerzeuger',
              lines: [
                { ...position, number: '1.1', name: 'Kupferrohr 15 mm' },
                {
                  ...text,
                  name: 'Bestandsanlage vorher entleeren',
                  description: 'Mit Hausmeister abstimmen.',
                },
                { ...text, name: 'Hinweis', description: 'Alle Preise gelten vier Wochen.' },
              ],
            },
            { number: '2', title: 'Konditionen', lines: [{ ...text, name: 'Zahlbar in 14 Tagen netto' }] },
          ],
        },
      ]),
    ).toEqual([
      {
        offerNumber: 'ANG-2026-014',
        workKind: 'job',
        change: false,
        timeAndMaterial: false,
        sections: [
          {
            number: '1',
            title: 'Wärmeerzeuger',
            lines: [
              {
                kind: 'position',
                number: '1.1',
                name: 'Kupferrohr 15 mm',
                description: '',
                quantity: '12.500',
                unitLabel: 'm',
              },
              {
                kind: 'text',
                name: 'Bestandsanlage vorher entleeren',
                description: 'Mit Hausmeister abstimmen.',
              },
            ],
          },
        ],
      },
    ]);
  });

  // One text line in one Titel, as the field reads it: kept, or left out with its empty Titel.
  const shownText = (name: string) =>
    fieldScopeFrom([
      {
        offerNumber: 'ANG-2026-014',
        workKind: 'job',
        sections: [
          {
            number: '1',
            title: 'Montage',
            lines: [{ kind: 'text', number: null, quantity: null, unitLabel: null, name, description: '' }],
          },
        ],
      },
    ])[0]?.sections.length === 1;

  test.each([
    ['Alle Preise gelten vier Wochen', false],
    ['Festpreis inkl. Anfahrt', false],
    ['3 % Skonto bei Zahlung in 10 Tagen', false],
    ['Zuzüglich 19 % MwSt.', false],
    ['Pauschal 450 €', false],
    ['Pauschal 450,-', false],
    ['Anfahrt pauschal 450 Euro', false],
    ['Anfahrt pauschal 450EUR', false],
    ['EUR 450 pauschal', false],
    ['Eurostecker setzen', true],
    ['Monteur-Stundensatz 85,00', false],
    ['Anfahrt 45,00', false],
    ['Entsorgungskosten trägt der Kunde', false],
    ['Heizkostenverteiler montieren', true],
    ['Rohr auf 1,50 m kürzen', true],
    ['Rohr auf 1,50\u00a0m kürzen', true],
    ['Vordruck auf 1,50\u202fbar einstellen', true],
    ['Anfahrt 45,00 inkl. Montage', false],
    ['Anfahrt 45,00 pauschal', false],
    ['Anfahrt 45,00 psch', false],
    ['Pauschal 120,- netto', false],
    ['1,50 m Kupferrohr', true],
    ['2,5 m² Fliesen', true],
    ['Vordruck auf 1,50 bar einstellen', true],
    ['Vorlauftemperatur auf 55,00 °C begrenzen', true],
    ['Brenner auf 18,50 kW drosseln', true],
    ['Einstellung 1,50 bar, Anfahrt 45,00', false],
    ['Anfahrt 45,00\nKW 50: Anlage prüfen', false],
    ['Kosten für Entsorgung trägt der Kunde', false],
    ['Heizungssteuerung neu verdrahten', true],
    ['Heizlastberechnung liegt vor', true],
    ['Zugang über den Hof', true],
  ])('the text line „%s“ reaches the field: %p', (name, expected) => {
    expect(shownText(name)).toBe(expected);
  });

  test('empties a Position’s description about money, leaves out a Position named after money and hides a Titel about money', () => {
    const position = { kind: 'free', number: '1.1', quantity: '1.000', unitLabel: 'Stk.' };
    expect(
      fieldScopeFrom([
        {
          offerNumber: 'ANG-2026-014',
          workKind: 'job',
          sections: [
            {
              number: '1',
              title: 'Preise Montage',
              lines: [
                { ...position, name: 'Montage', description: 'Montage inkl. Anfahrt für 450 €' },
                { ...position, number: '1.2', name: 'Anfahrt pauschal 45,-', description: '' },
              ],
            },
          ],
        },
      ])[0]?.sections,
    ).toEqual([
      {
        number: '1',
        title: 'Titel 1',
        lines: [
          {
            kind: 'position',
            number: '1.1',
            name: 'Montage',
            description: '',
            quantity: '1.000',
            unitLabel: 'Stk.',
          },
        ],
      },
    ]);
  });

  test.each([
    [
      'a price between work lines',
      'Rohr montieren\nAnfahrt 45,00\nAnlage prüfen',
      'Rohr montieren\nAnlage prüfen',
    ],
    ['a price first', 'Anfahrt 45,00\nAnlage prüfen', 'Anlage prüfen'],
    ['a price last', 'Anlage prüfen\nAnfahrt 45,00', 'Anlage prüfen'],
    ['a unit on the next line', 'Anfahrt 45,00\nKW 50: Anlage prüfen', 'KW 50: Anlage prüfen'],
    ['measurements', 'Rohr 12,50 m\nAnfahrt 45,00\nVorlauf 55,00 °C', 'Rohr 12,50 m\nVorlauf 55,00 °C'],
    ['a non-breaking space', 'Rohr 12,50\u00a0m\nAnfahrt 45,00', 'Rohr 12,50\u00a0m'],
    ['only prices', 'Anfahrt 45,00\nMontage 85,00', ''],
    [
      'multiple rate continuations',
      'Rohr montieren\nStundensatz:\nMonteur 85\nHelfer 65\nAnlage prüfen',
      'Rohr montieren\nAnlage prüfen',
    ],
    [
      'a numbered rate heading',
      'Rohr montieren\nStundensatz (Pos. 1):\nMonteur 85\nAnlage prüfen',
      'Rohr montieren\nAnlage prüfen',
    ],
    [
      'a blank rate separator',
      'Rohr montieren\nStundensatz:\n\nMonteur 85\nAnlage prüfen',
      'Rohr montieren\nAnlage prüfen',
    ],
    [
      'work after a complete split price',
      'Anfahrt 450\n,- zzgl. MwSt.\nKW 50: Anlage prüfen',
      'KW 50: Anlage prüfen',
    ],
    [
      'a split suffix beside tax text',
      'Rohr montieren\nAnfahrt 450\n,- zzgl. MwSt.\nAnlage prüfen',
      'Rohr montieren\nAnlage prüfen',
    ],
    [
      'a split suffix across a blank line',
      'Rohr montieren\nAnfahrt 450\n\n,-\nAnlage prüfen',
      'Rohr montieren\nAnlage prüfen',
    ],
    [
      'a rate with a trade label',
      'Rohr montieren\nStundensatz:\nMonteur 85\nAnlage prüfen',
      'Rohr montieren\nAnlage prüfen',
    ],
    [
      'a part number beside a complete price',
      'Ersatzteilnummer\n12345678\nAnfahrt 45,00',
      'Ersatzteilnummer\n12345678',
    ],
    [
      'a split price suffix',
      'Rohr montieren\nAnfahrt 450\n,-\nAnlage prüfen',
      'Rohr montieren\nAnlage prüfen',
    ],
    ['a split price label', 'Festpreis\n450', ''],
    ['a standalone rate', 'Anlage prüfen\nStundensatz:\n85', 'Anlage prüfen'],
    [
      'Unicode line separators',
      'Rohr montieren\u2028Anfahrt 45,00\u2028Anlage prüfen',
      'Rohr montieren\nAnlage prüfen',
    ],
    [
      'Unicode paragraph separators',
      'Rohr montieren\u2029Anfahrt 45,00\u2029Anlage prüfen',
      'Rohr montieren\nAnlage prüfen',
    ],
  ])('keeps only description lines without prices: %s', (_label, description, expected) => {
    for (const kind of ['free', 'text']) {
      const scope = fieldScopeFrom([
        {
          offerNumber: 'ANG-2026-021',
          workKind: 'job',
          change: true,
          sections: [
            {
              number: '1',
              title: 'Montage',
              lines: [
                {
                  kind,
                  number: '1.1',
                  name: 'Heizkreis prüfen',
                  description,
                  quantity: '1.000',
                  unitLabel: 'Stk.',
                },
              ],
            },
          ],
        },
      ]);
      if (kind === 'text' && expected === '') {
        expect(scope[0]?.sections).toEqual([]);
      } else {
        expect(scope[0]?.sections[0]?.lines[0]?.description).toBe(expected);
      }
    }
  });

  test('refuses a malformed answer instead of showing a part of it', () => {
    expect(() => fieldScopeFrom([{ offerNumber: 'ANG-2026-014' }])).toThrow('work_scope_read_failed');
  });
});
