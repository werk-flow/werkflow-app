import { describe, expect, test } from 'bun:test';
import {
  articleFitsUnit,
  initialBasketChoice,
  keptBasketChoice,
  offersBasketChoice,
  proposeBasketLine,
  unitMismatchMessage,
  type IdsLineMatches,
} from './basket-proposals';
import type { StoredBasketLine } from './basket-schemas';

const copper = { id: 'a1', name: 'Kupferrohr 15 mm', unit: 'meter', purchaseUnit: null };
const clamp = { id: 'a2', name: 'Rohrschelle 15 mm', unit: 'piece', purchaseUnit: null };
const catalogRow = { id: 'c1', name: 'Kupferrohr 18 mm', unit: 'meter' };
const none: IdsLineMatches = { reference: null, gtinArticles: [], catalogArticle: null };

const line = (overrides: Partial<StoredBasketLine> = {}): StoredBasketLine => ({
  kind: 'normal',
  articleNumber: 'NR-1001',
  gtin: null,
  quantity: '10',
  unitCode: 'MTR',
  shortText: 'Kupferrohr',
  netPrice: null,
  priceBasis: null,
  notice: null,
  errorCode: null,
  errorText: null,
  technicalClarification: false,
  hasRawMaterialSurcharge: false,
  ...overrides,
});

describe('the proposal per line follows the design order', () => {
  test('the supplier reference wins over every other match', () => {
    expect(
      proposeBasketLine({ reference: copper, gtinArticles: [clamp], catalogArticle: catalogRow }),
    ).toEqual({ choice: 'reference', article: copper });
  });

  test('then the one GTIN match, then the catalog row', () => {
    expect(proposeBasketLine({ ...none, gtinArticles: [clamp], catalogArticle: catalogRow })).toEqual({
      choice: 'gtin',
      article: clamp,
    });
    expect(proposeBasketLine({ ...none, catalogArticle: catalogRow })).toEqual({
      choice: 'catalog',
      catalogArticle: catalogRow,
    });
  });

  test('two GTIN matches propose none of them', () => {
    expect(proposeBasketLine({ ...none, gtinArticles: [copper, clamp] })).toEqual({ choice: 'item' });
    expect(proposeBasketLine({ ...none, gtinArticles: [copper, clamp], catalogArticle: catalogRow })).toEqual(
      {
        choice: 'catalog',
        catalogArticle: catalogRow,
      },
    );
  });

  test('without any match the office picks the article', () => {
    expect(proposeBasketLine(none)).toEqual({ choice: 'item' });
  });
});

describe('a line starts with its proposal unless the shop marked it', () => {
  const proposal = { choice: 'reference', article: copper } as const;
  test.each([
    ['an error code', line({ errorCode: '17' })],
    ['an alternative line', line({ kind: 'alternate' })],
    ['an as-needed line', line({ kind: 'provis' })],
    ['an as-needed line in capitals', line({ kind: 'PROVIS' })],
  ])('%s starts as „Nicht übernehmen“', (_name, marked) => {
    expect(initialBasketChoice(marked, proposal)).toBe('skip');
  });

  test('a normal line and a line without a kind start with the proposal', () => {
    expect(initialBasketChoice(line(), proposal)).toBe('reference');
    expect(initialBasketChoice(line({ kind: null }), { choice: 'item' })).toBe('item');
  });
});

describe('an article counts a line in its own or its reference purchase unit', () => {
  test('the base unit or the purchase unit fits', () => {
    expect(articleFitsUnit('meter', copper)).toBe(true);
    expect(articleFitsUnit('roll', { unit: 'meter', purchaseUnit: 'roll' })).toBe(true);
  });

  test('another unit, or a code that maps to none, never fits', () => {
    expect(articleFitsUnit('piece', copper)).toBe(false);
    expect(articleFitsUnit(null, copper)).toBe(false);
    expect(articleFitsUnit(null, { unit: 'meter', purchaseUnit: null })).toBe(false);
  });

  test('the mark names both units in German', () => {
    expect(unitMismatchMessage('Dutzend', 'piece')).toBe(
      'Einheit passt nicht: Shop liefert Dutzend, Artikel zählt in Stück',
    );
  });
});

describe('the choices a line offers', () => {
  const catalogLine = {
    proposal: proposeBasketLine({ ...none, catalogArticle: catalogRow }),
    withoutArticleAllowed: true,
    initialChoice: 'catalog' as const,
  };

  test('a line offers its proposal, another article, without one where allowed, and none', () => {
    expect(offersBasketChoice(catalogLine, 'catalog')).toBe(true);
    expect(offersBasketChoice(catalogLine, 'reference')).toBe(false);
    expect(offersBasketChoice(catalogLine, 'item')).toBe(true);
    expect(offersBasketChoice({ ...catalogLine, withoutArticleAllowed: false }, 'without_article')).toBe(
      false,
    );
    expect(offersBasketChoice(catalogLine, 'skip')).toBe(true);
  });

  test('a choice the refreshed line no longer offers falls back to its initial choice; one it offers stays', () => {
    // Another session adopted the catalog article: the line now proposes the reference.
    const refreshed = {
      proposal: proposeBasketLine({ ...none, reference: copper, catalogArticle: catalogRow }),
      withoutArticleAllowed: false,
      initialChoice: 'reference' as const,
    };
    expect(keptBasketChoice(refreshed, 'catalog')).toBe('reference');
    expect(keptBasketChoice(refreshed, 'without_article')).toBe('reference');
    expect(keptBasketChoice(refreshed, 'item')).toBe('item');
    expect(keptBasketChoice(refreshed, 'skip')).toBe('skip');
  });
});
