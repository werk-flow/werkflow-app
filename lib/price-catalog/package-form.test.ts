import { describe, expect, test } from 'bun:test';

import {
  emptyPackageLine,
  PACKAGE_ADD_LINE_FIELD,
  PACKAGE_NAME_FIELD,
  packageFormOf,
  packageLineFieldId,
  parsePackageForm,
} from './package-form';
import type { PackageListEntry } from './packages';

const ARTICLE = '7b0c1d2e-3f40-4a51-8b62-7c8d9e0f1a2b';
const LEISTUNG = '1a2b3c4d-5e6f-4a70-8b81-9c0d1e2f3a4b';

const stored: PackageListEntry = {
  id: '2b3c4d5e-6f70-4a81-9b92-0c1d2e3f4a5b',
  name: 'Heizungswartung Gas-Brennwert',
  version: 3,
  archived: false,
  lines: [
    {
      kind: 'leistung',
      entryId: LEISTUNG,
      number: 'L-7',
      name: 'Monteurstunde',
      description: '',
      unit: 'hour',
      quantity: '0.500',
      unitPriceCents: null,
      taxRateBasisPoints: null,
      archived: false,
    },
    {
      kind: 'free',
      entryId: null,
      number: null,
      name: 'Wartungspauschale',
      description: 'Brenner reinigen',
      unit: 'flat_rate',
      quantity: '1.000',
      unitPriceCents: 8950,
      taxRateBasisPoints: 700,
      archived: false,
    },
  ],
};

describe('a Paket form', () => {
  test('a stored Paket reads back into the same lines the next save sends', () => {
    const parsed = parsePackageForm(packageFormOf(stored));
    expect(parsed).toEqual({
      ok: true,
      value: {
        name: 'Heizungswartung Gas-Brennwert',
        lines: [
          { kind: 'leistung', leistungId: LEISTUNG, quantity: '0.5' },
          {
            kind: 'free',
            name: 'Wartungspauschale',
            description: 'Brenner reinigen',
            unit: 'flat_rate',
            quantity: '1',
            unitPriceCents: 8950,
            taxRateBasisPoints: 700,
          },
        ],
      },
    });
  });

  test('an article line keeps a quantity with three decimals and a negative one', () => {
    const form = {
      name: ' Rohrpaket ',
      lines: [
        { ...emptyPackageLine('a', 'article'), entryId: ARTICLE, quantity: '2,125' },
        { ...emptyPackageLine('b', 'article'), entryId: ARTICLE, quantity: '-1' },
      ],
    };
    expect(parsePackageForm(form)).toEqual({
      ok: true,
      value: {
        name: 'Rohrpaket',
        lines: [
          { kind: 'article', articleId: ARTICLE, quantity: '2.125' },
          { kind: 'article', articleId: ARTICLE, quantity: '-1' },
        ],
      },
    });
  });

  test('every field at fault names its sentence under its control, and a Paket needs a line', () => {
    const form = {
      name: '',
      lines: [
        { ...emptyPackageLine('a', 'leistung'), quantity: '1,2345' },
        { ...emptyPackageLine('b', 'free'), unit: 'barrel', price: 'abc' },
      ],
    };
    const parsed = parsePackageForm(form);
    expect(parsed.ok ? null : parsed.errors).toEqual({
      [PACKAGE_NAME_FIELD]: 'Gib dem Paket einen Namen.',
      [packageLineFieldId(0, 'entry')]: 'Wähle eine Leistung.',
      [packageLineFieldId(0, 'quantity')]: 'Gib die Menge an, höchstens drei Nachkommastellen.',
      [packageLineFieldId(1, 'name')]: 'Gib der Position eine Bezeichnung.',
      [packageLineFieldId(1, 'unit')]: 'Wähle eine Einheit.',
      [packageLineFieldId(1, 'price')]: 'Gib den Netto-Einzelpreis an, zum Beispiel 72,50.',
    });
    const empty = parsePackageForm({ name: 'Leer', lines: [] });
    expect(empty.ok ? null : empty.errors).toEqual({
      [PACKAGE_ADD_LINE_FIELD]: 'Füge mindestens eine Zeile hinzu.',
    });
  });
});
