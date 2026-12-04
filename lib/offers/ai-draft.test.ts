import { expect, test } from 'bun:test';

import { offerAiDraftNote } from './ai-draft';

const leistung = {
  kind: 'free',
  name: 'Heizkörper tauschen',
  source: { kind: 'leistung' },
  unitPriceCents: 0,
} as const;
const priced = { kind: 'free', name: 'Montage', source: null, unitPriceCents: 4_500 } as const;
const unpriced = { kind: 'free', name: 'Entsorgung', source: null, unitPriceCents: 0 } as const;
const text = { kind: 'text', name: 'Hinweis' } as const;

test('an offer WerkFlow KI never drafted carries no label, even with a free Position at 0 €', () => {
  expect(offerAiDraftNote({ contentVersion: 3, sections: [{ positions: [unpriced] }] }, null)).toBeNull();
});

test('the draft keeps its label until a person saves another version', () => {
  const draft = { sections: [{ positions: [priced, text] }] };
  expect(offerAiDraftNote({ ...draft, contentVersion: 5 }, 5)).toEqual({ unpriced: [] });
  expect(offerAiDraftNote({ ...draft, contentVersion: 6 }, 5)).toBeNull();
});

test('an unchanged save of a draft with a free Position at 0 € does not confirm it: the label names the Position as the editor numbers it', () => {
  // A text line carries no number, so the free Position after it is 2.1, as the editor and the PDF print it.
  const content = { sections: [{ positions: [leistung] }, { positions: [text, unpriced] }] };
  expect(offerAiDraftNote({ ...content, contentVersion: 6 }, 5)).toEqual({ unpriced: ['2.1 Entsorgung'] });
  expect(
    offerAiDraftNote({ sections: [{ positions: [leistung, priced] }], contentVersion: 7 }, 5),
  ).toBeNull();
});

test('content read before a newer draft committed is office content: no label, even with a free Position at 0 €', () => {
  expect(offerAiDraftNote({ sections: [{ positions: [unpriced] }], contentVersion: 4 }, 5)).toBeNull();
});
