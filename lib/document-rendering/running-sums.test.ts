import { describe, expect, test } from 'bun:test';

import {
  baseDocument,
  expectPageFrame,
  FILLER,
  firstStationery,
  followingStationery,
  PAGE_HEIGHT,
  pageOf,
  position,
  readPages,
  type TextLine,
} from '@/lib/testing/fixtures/rendered-pages';
import { formatEuroCents } from './format';
import type { BusinessDocument, DocumentSection } from './model';
import { pageGeometry } from './page-geometry';

const { renderBusinessDocument } = await import('./render');
const { carryOverCents } = await import('./running-sums');

type TableLine = DocumentSection['positions'][number];

/** What a line adds to its section's sum: a Bedarfs- or Alternativposition and a text line add nothing. */
const inSum = (line: TableLine) =>
  line.kind === 'standard' || line.kind === 'adjustment' ? line.amountCents : 0;
const sumOf = (values: number[]) => values.reduce((sum, value) => sum + value, 0);

/** Five Titel of a long offer: varied amounts, a text line, a Bedarfs- and an Alternativposition, a Nachlass. */
const runningSections: DocumentSection[] = Array.from({ length: 5 }, (_, sectionIndex) => {
  const number = String(sectionIndex + 1);
  const positions: TableLine[] = Array.from({ length: 12 }, (_, index) => {
    const positionNumber = `${number}.${index + 1}`;
    const amountCents = 10000 + sectionIndex * 3317 + index * 1289;
    const kind =
      sectionIndex === 1 && index === 4
        ? 'bedarf'
        : sectionIndex === 2 && index === 7
          ? 'alternative'
          : 'standard';
    return position(positionNumber, {
      text: `Bauteil ${positionNumber} mit einer längeren Bezeichnung über zwei Zeilen hinweg`,
      description: `Beschreibung ${positionNumber}: ${FILLER.repeat([1, 2, 3, 1, 2, 4][index % 6] ?? 1)}`,
      unitPriceCents: amountCents,
      amountCents,
      kind,
      ...(kind === 'alternative' && { alternativeTo: { number: `${number}.1`, differenceCents: 2500 } }),
    });
  });
  if (sectionIndex === 0) {
    positions.splice(3, 0, { kind: 'text', text: 'Hinweis zur Montage', description: 'Nach Absprache.' });
  }
  if (sectionIndex === 3) {
    positions.push({
      kind: 'adjustment',
      number: '4.13',
      text: 'Nachlass Titel 4',
      description: '',
      amountCents: -12345,
      mark: '3 % auf Titel 4',
    });
  }
  return { number, title: `Gewerk ${number}`, positions, subtotalCents: sumOf(positions.map(inSum)) };
});

/** Titel 1 to 4 at 19 %, Titel 5 at 7 %. */
const runningTotals = (() => {
  const net19 = sumOf(runningSections.slice(0, 4).map((section) => section.subtotalCents));
  const net7 = runningSections[4]?.subtotalCents ?? 0;
  const vat19 = Math.round(net19 * 0.19);
  const vat7 = Math.round(net7 * 0.07);
  return {
    byRate: [
      { rateBasisPoints: 1900, netCents: net19, vatCents: vat19, grossCents: net19 + vat19 },
      { rateBasisPoints: 700, netCents: net7, vatCents: vat7, grossCents: net7 + vat7 },
    ],
    netCents: net19 + net7,
    vatCents: vat19 + vat7,
    grossCents: net19 + vat19 + net7 + vat7,
  };
})();

const runningHead = [
  { label: 'Angebot', value: 'ANG-2026-17' },
  { label: 'Kunden-Nr.', value: '10042' },
  { label: 'Datum', value: '12.11.2026' },
];
const runningOffer: BusinessDocument = {
  ...baseDocument(runningSections),
  metaRows: runningHead,
  followingPageHead: runningHead,
  runningSums: true,
  totals: runningTotals,
};
const RUNNING_HEAD_LINE = 'Angebot ANG-2026-17 · Kunden-Nr. 10042 · Datum 12.11.2026';

describe('a long offer’s running sums', () => {
  test('carries the sum of the Positionen on the pages before to each continued page’s foot and the next page’s head', async () => {
    const amountOf = new Map(
      runningSections.flatMap((section) =>
        section.positions.flatMap((line) =>
          line.kind === 'text' ? [] : [[line.number, inSum(line)] as const],
        ),
      ),
    );
    const numbersOn = (lines: TextLine[]) =>
      lines.flatMap((line) => {
        const number = /^(\d+\.\d+) /.exec(line.text)?.[1];
        return number && amountOf.has(number) ? [number] : [];
      });
    const onStationery = {
      ...runningOffer,
      stationery: { firstPage: firstStationery, followingPages: followingStationery },
    };
    for (const document of [runningOffer, onStationery]) {
      const pages = await readPages(await renderBusinessDocument(document));
      if (!document.stationery) expect(pages).toHaveLength(17);
      expectPageFrame(pages);
      const lastTablePage = pages.findLastIndex((lines) =>
        lines.some((line) => line.text.startsWith(`Summe ${runningSections.length} `)),
      );
      let before = 0;
      pages.forEach((lines, index) => {
        const carries = lines.filter((line) => line.text.startsWith('Übertrag '));
        const expected = index > 0 && index <= lastTablePage ? [`Übertrag ${formatEuroCents(before)}`] : [];
        before += sumOf(numbersOn(lines).map((number) => amountOf.get(number) ?? Number.NaN));
        if (index < lastTablePage) expected.push(`Übertrag ${formatEuroCents(before)}`);
        expect(
          carries.map((line) => line.text),
          `Seite ${index + 1}`,
        ).toEqual(expected);
        // The head's carry-over opens the table, the foot's closes it above the page number.
        const rows = lines.filter((line) => /^(\d+\.\d+ |Summe |Beschreibung )/.test(line.text));
        const pageNumber = lines.find((line) => line.text.startsWith('Seite '));
        if (index > 0 && index <= lastTablePage) {
          expect(carries[0]?.top ?? 0).toBeLessThan(Math.min(...rows.map((line) => line.top)));
        }
        if (index < lastTablePage) {
          expect(carries.at(-1)?.top ?? 0).toBeGreaterThan(Math.max(...rows.map((line) => line.top)));
          expect(carries.at(-1)?.top ?? PAGE_HEIGHT).toBeLessThan(pageNumber?.top ?? 0);
        }
      });
      // After the last Titel, the running sum is the net total.
      expect(before).toBe(runningTotals.netCents);
    }
  });

  test('a recap lists every Titel with its sum after the last Titel and before the totals', async () => {
    const pages = await readPages(await renderBusinessDocument(runningOffer));
    const recapPage = pageOf(pages, 'Zusammenstellung');
    const text = pages[recapPage]?.map((line) => line.text) ?? [];
    const start = text.indexOf('Zusammenstellung');
    expect(pageOf(pages, `Summe ${runningSections.length} `)).toBeLessThanOrEqual(recapPage);
    expect(text.slice(start + 1, start + 1 + runningSections.length)).toEqual(
      runningSections.map(
        (section) => `${section.number} ${section.title} ${formatEuroCents(section.subtotalCents)}`,
      ),
    );
    expect(text[start + 1 + runningSections.length]).toBe('USt.-Satz Netto USt. Brutto');
    // The recap adds up to the net total, which the totals split by the two VAT rates.
    expect(sumOf(runningSections.map((section) => section.subtotalCents))).toBe(runningTotals.netCents);
    const amounts = (row: { netCents: number; vatCents: number; grossCents: number }) =>
      [row.netCents, row.vatCents, row.grossCents].map(formatEuroCents).join(' ');
    const [at19, at7] = runningTotals.byRate;
    expect(text).toContain(`19 % ${at19 ? amounts(at19) : ''}`);
    expect(text).toContain(`7 % ${at7 ? amounts(at7) : ''}`);
    expect(text).toContain(`Gesamt ${amounts(runningTotals)}`);
  });

  test('a single Titel gets no recap, and a document without running sums neither carries nor recaps', async () => {
    const [single] = runningSections;
    const oneTitel = { ...runningOffer, sections: single ? [single] : [] };
    const without = { ...runningOffer, runningSums: false };
    const textOf = async (document: BusinessDocument) =>
      (await readPages(await renderBusinessDocument(document))).flat().map((line) => line.text);
    expect(await textOf(oneTitel)).not.toContain('Zusammenstellung');
    expect(
      (await textOf(without)).some((line) => line.startsWith('Übertrag') || line === 'Zusammenstellung'),
    ).toBe(false);
  });

  test('every page after the first heads with the number, the Kunden-Nr. and the date', async () => {
    const pages = await readPages(await renderBusinessDocument(runningOffer));
    expect(pages[0]?.map((line) => line.text)).toContain('Kunden-Nr. 10042');
    expect(pages[0]?.map((line) => line.text)).not.toContain(RUNNING_HEAD_LINE);
    for (const lines of pages.slice(1)) expect(lines[0]?.text).toBe(RUNNING_HEAD_LINE);
  });

  test('the carry-over adds the amounts in the sum and leaves out Bedarfs-, Alternativpositionen and text', () => {
    const lines: TableLine[] = [
      position('1.1', { amountCents: 12000 }),
      position('1.2', { amountCents: 5000, kind: 'bedarf' }),
      position('1.3', { amountCents: 7000, kind: 'alternative' }),
      { kind: 'text', text: 'Hinweis', description: '' },
      {
        kind: 'adjustment',
        number: '1.4',
        text: 'Nachlass',
        description: '',
        amountCents: -2500,
        mark: null,
      },
      position('1.5', { amountCents: -100 }),
    ];
    expect(carryOverCents(lines)).toBe(9400);
    expect(carryOverCents([])).toBe(0);
  });

  test('renders to the same bytes twice', async () => {
    expect(
      Buffer.from(await renderBusinessDocument(runningOffer)).equals(
        Buffer.from(await renderBusinessDocument(runningOffer)),
      ),
    ).toBe(true);
  });
});

describe('the running sums on the narrowest following page', () => {
  // Following stationery as narrow and low as its margins may leave the content.
  const margins = { topMm: 70, rightMm: 29, bottomMm: 98, leftMm: 60 };
  const narrow = (document: BusinessDocument): BusinessDocument => ({
    ...document,
    stationery: { firstPage: firstStationery, followingPages: { ...followingStationery, margins } },
  });
  const contentBottom = pageGeometry({ firstPage: firstStationery.margins, followingPages: margins }, 0)
    .followingBox.bottom;

  test('a Titel title with line breaks prints as one line, so its heading, carry-over and sum stay inside the page', async () => {
    // As long as a Titel title may be, in lines a request could send but the editor's one-line field cannot.
    const title = Array.from({ length: 28 }, (_, index) => `Titel${index + 1}`)
      .join('\n')
      .slice(0, 200);
    const [first, second] = runningSections;
    const sections = first && second ? [first, { ...second, title }] : [];
    const pages = await readPages(await renderBusinessDocument(narrow({ ...runningOffer, sections })));
    for (const [index, lines] of pages.entries()) {
      if (index === 0) continue;
      const below = lines.filter((line) => line.top > contentBottom && !line.text.startsWith('Seite '));
      expect(
        below.map((line) => line.text),
        `Seite ${index + 1}`,
      ).toEqual([]);
    }
    expect(pages.flat().some((line) => line.text.startsWith('2 Titel1 Titel2 Titel3'))).toBe(true);
  });

  test('a long or multiline Kunden-Nr. stays with its label in the page head, above the table', async () => {
    const twoPages: BusinessDocument = {
      ...baseDocument([
        {
          number: '1',
          title: 'Gewerk 1',
          subtotalCents: 300000,
          positions: Array.from({ length: 30 }, (_, index) => position(`1.${index + 1}`)),
        },
      ]),
      runningSums: true,
    };
    // A UUID with offer numbers of every length around the break, so one of them puts the label at a
    // line's end; a value wider than the line; a value with line breaks.
    const cases: Array<[customerNumber: string, digits: number]> = [
      ...Array.from({ length: 12 }, (_, index): [string, number] => [
        '550e8400-e29b-41d4-a716-446655440000',
        index + 1,
      ]),
      ['W'.repeat(100), 3],
      ['AB-123\nCD-456\nEF-789', 3],
    ];
    for (const [customerNumber, digits] of cases) {
      const head = [
        { label: 'Angebot', value: `ANG-2026-${'1'.repeat(digits)}, Revision 1` },
        { label: 'Kunden-Nr.', value: customerNumber },
        { label: 'Datum', value: '12.11.2026' },
      ];
      const [, second = []] = await readPages(
        await renderBusinessDocument(narrow({ ...twoPages, metaRows: head, followingPageHead: head })),
      );
      const tableTop = second.find((line) => line.text.startsWith('Pos. '))?.top ?? 0;
      const headLines = second.filter((line) => line.top < tableTop).map((line) => line.text);
      const label = `${customerNumber.slice(0, 8)} / ${digits}`;
      expect(headLines, label).not.toContain('Kunden-Nr.');
      expect(headLines.join(' '), label).toContain(
        `Kunden-Nr. ${customerNumber.replace(/\s+/g, ' ').slice(0, 15)}`,
      );
      expect(headLines.join(' '), label).toContain('Datum 12.11.2026');
    }
  });

  test('a recap that fills the page leaves the totals in one piece', async () => {
    const sections = Array.from({ length: 16 }, (_, index) => ({
      number: String(index + 1),
      title: `Gewerk ${index + 1}`,
      subtotalCents: 10000,
      positions: [position(`${index + 1}.1`)],
    }));
    const pages = await readPages(
      await renderBusinessDocument(
        narrow({ ...baseDocument(sections), runningSums: true, totals: runningTotals }),
      ),
    );
    const pageWith = (prefix: string) =>
      pages.findIndex((lines) => lines.some((line) => line.text.startsWith(prefix)));
    expect(pageWith('Zusammenstellung')).toBeGreaterThan(-1);
    expect(['USt.-Satz', '19 %', '7 %', 'Gesamt '].map(pageWith)).toEqual(
      Array(4).fill(pageWith('USt.-Satz')),
    );
  });
});
