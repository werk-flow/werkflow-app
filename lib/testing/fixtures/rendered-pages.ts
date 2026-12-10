// The renderer tests' reading of a rendered PDF and their documents: each
// page's text lines with their place, a plain offer, and stationery for the
// first and the following pages.
import { expect } from 'bun:test';
import { deflateSync } from 'node:zlib';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { getDocumentProxy } from 'unpdf';

import type { BusinessDocument, DocumentPosition, DocumentSection } from '@/lib/document-rendering/model';

type StationeryPage = NonNullable<BusinessDocument['stationery']>['firstPage'];

export const MM = 72 / 25.4;
export const PAGE_HEIGHT = 297 * MM;
export const TABLE_HEADER = 'Pos. Bezeichnung Menge Einzelpreis Gesamt';

export type TextLine = { text: string; top: number; left: number };

/** Each page's text as lines from top to bottom, with each line's distance from the top edge in points. */
export async function readPages(bytes: Uint8Array): Promise<TextLine[][]> {
  const pdf = await getDocumentProxy(bytes.slice());
  const pages: TextLine[][] = [];
  for (let number = 1; number <= pdf.numPages; number += 1) {
    const content = await (await pdf.getPage(number)).getTextContent();
    const rows = new Map<number, Array<{ x: number; text: string }>>();
    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const x = Number(item.transform[4]);
      const y = Number(item.transform[5]);
      const key = Math.round(y);
      rows.set(key, [...(rows.get(key) ?? []), { x, text: item.str }]);
    }
    pages.push(
      [...rows.entries()]
        .sort(([a], [b]) => b - a)
        .map(([y, parts]) => ({
          top: PAGE_HEIGHT - y,
          left: Math.min(...parts.map((part) => part.x)),
          text: parts
            .sort((a, b) => a.x - b.x)
            .map((part) => part.text)
            .join(' '),
        })),
    );
  }
  return pages;
}

export const pageOf = (pages: TextLine[][], startsWith: string): number =>
  pages.findIndex((lines) => lines.some((line) => line.text.startsWith(startsWith)));

export const position = (number: string, details: Partial<DocumentPosition> = {}): DocumentPosition => ({
  number,
  text: `Leistung ${number}`,
  description: '',
  quantity: '1',
  unitLabel: 'Stk.',
  unitPriceCents: 10000,
  amountCents: 10000,
  kind: 'standard',
  ...details,
});

export const baseDocument = (sections: DocumentSection[]): BusinessDocument => ({
  issuedOn: '2026-11-12',
  sender: {
    name: 'Haustechnik Sonnenberg GmbH',
    addressLines: ['Am Werkhof 3', '54321 Sonnenberg'],
    logo: null,
  },
  recipientLines: [
    'Hausverwaltung Lindenhof GmbH',
    'Erika Musterfrau',
    'Lindenstraße 12',
    '12345 Musterstadt',
  ],
  title: 'Angebot ANG-2026-17',
  metaRows: [
    { label: 'Angebot', value: 'ANG-2026-17' },
    { label: 'Datum', value: '12.11.2026' },
  ],
  openingText: 'Sehr geehrte Frau Musterfrau,\nwir bieten Ihnen an:',
  sections,
  totals: {
    byRate: [
      { rateBasisPoints: 1900, netCents: 100000, vatCents: 19000, grossCents: 119000 },
      { rateBasisPoints: 700, netCents: 10000, vatCents: 700, grossCents: 10700 },
    ],
    netCents: 110000,
    vatCents: 19700,
    grossCents: 129700,
  },
  closingText: 'Mit freundlichen Grüßen\nHaustechnik Sonnenberg GmbH',
  footerColumns: [
    ['Haustechnik Sonnenberg GmbH', 'Am Werkhof 3, 54321 Sonnenberg'],
    ['Musterbank', 'IBAN DE00 0000 0000 0000 0000 00'],
  ],
  stationery: null,
});

export const FILLER =
  'Liefern und montieren nach Herstellervorgabe, inklusive Befestigungsmaterial, Dichtungen und Kleinteilen, Anschluss an die vorhandenen Leitungen, Druckprobe, Spülung und Dokumentation im Arbeitsnachweis.';

/** A one-page PDF stationery with a text mark, for the first page. */
async function stationeryPdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const page = pdf.addPage([210 * MM, PAGE_HEIGHT]);
  page.drawText('BRIEFPAPIER ERSTE SEITE', {
    x: 25 * MM,
    y: PAGE_HEIGHT - 20 * MM,
    size: 12,
    font: await pdf.embedFont(StandardFonts.Helvetica),
  });
  return pdf.save();
}

/** A one-pixel grey PNG, for the following pages. */
export function stationeryPng(): Uint8Array {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (bytes: Buffer) => {
    let c = 0xffffffff;
    for (const byte of bytes) c = (crcTable[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header.set([8, 0, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from([0, 0xf0]))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export const firstStationery: StationeryPage = {
  file: { format: 'pdf', bytes: await stationeryPdf() },
  margins: { topMm: 60, rightMm: 30, bottomMm: 40, leftMm: 40 },
};
export const followingStationery: StationeryPage = {
  file: { format: 'png', bytes: stationeryPng() },
  margins: { topMm: 45, rightMm: 30, bottomMm: 40, leftMm: 30 },
};

/** Every page's page number, and the table header on each page that holds a table row. */
export function expectPageFrame(pages: TextLine[][]): void {
  pages.forEach((lines, index) => {
    expect(lines.map((line) => line.text)).toContain(`Seite ${index + 1} von ${pages.length}`);
    const holdsTableRow = lines.some((line) => /^(\d+\.\d+ |Summe \d)/.test(line.text));
    if (holdsTableRow) expect(lines.map((line) => line.text)).toContain(TABLE_HEADER);
  });
}
