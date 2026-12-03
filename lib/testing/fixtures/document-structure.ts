import type { DocumentType } from '@/lib/document-structure/analyze';
import type { PdfPage } from '@/lib/document-structure/pdf-writer';

// Synthetic SHK documents for the structure probe's tests and self-test: a
// made-up company („Haustechnik Sonnenberg GmbH“) and made-up people,
// streets, numbers, emails and an example IBAN. Each row is a y position
// and cells at x positions, in points on an A4 page.

type FixtureRow = { y: number; size?: number; cells: readonly (readonly [number, string])[] };

export type FixtureDocument = {
  name: string;
  type: DocumentType;
  rows: readonly FixtureRow[];
  labels: readonly string[];
  table: { columns: readonly string[]; rows: number } | null;
};

const fixtureRow = (y: number, ...cells: (readonly [number, string])[]): FixtureRow => ({ y, cells });
const title = (y: number, text: string): FixtureRow => ({ y, size: 16, cells: [[50, text]] });
const fixtureLine = (y: number, text: string): FixtureRow => fixtureRow(y, [50, text]);

const SENDER = 'Haustechnik Sonnenberg GmbH · Lindenweg 12 · 12345 Musterstadt';
const CONTACT = 'Tel. 0123 456789 · info@sonnenberg-haustechnik.de · IBAN DE89 3704 0044 0532 0130 00';

export const FIXTURE_DOCUMENTS: readonly FixtureDocument[] = [
  {
    name: 'kundenliste',
    type: 'kundenliste',
    labels: ['Stand'],
    table: { columns: ['Nr.', 'Name', 'Vorname', 'Straße', 'PLZ', 'Ort', 'Telefon', 'E-Mail'], rows: 4 },
    rows: [
      title(60, 'Kundenliste'),
      fixtureLine(90, 'Stand: 01.12.2026'),
      ...[
        ['Nr.', 'Name', 'Vorname', 'Straße', 'PLZ', 'Ort', 'Telefon', 'E-Mail'],
        [
          '1001',
          'Mustermann',
          'Max',
          'Lindenweg 12',
          '12345',
          'Musterstadt',
          '0123 456789',
          'max.mustermann@example.de',
        ],
        [
          '1002',
          'Musterfrau',
          'Erika',
          'Berliner Straße 5a',
          '54321',
          'Beispielhausen',
          '0987 / 65 43 21',
          'erika@musterfrau.example',
        ],
        ['1003', 'Koch', 'Thomas', 'Am Ring 12-14', '01234', 'Essen', '+49 30 1234567', 't.koch@example.com'],
        [
          '1004',
          'Kamin',
          'Klaus',
          'Hauptstr. 7',
          '98765',
          'Beispielstadt',
          '06221 123456',
          'kbl@example.org',
        ],
      ].map((cells, index) => ({
        ...fixtureRow(
          130 + index * 20,
          ...cells.map(
            (text, column) => [[30, 70, 145, 185, 265, 295, 360, 430][column] ?? 0, text] as const,
          ),
        ),
        size: 8,
      })),
    ],
  },
  {
    name: 'angebot',
    type: 'angebot',
    labels: ['Angebotsnummer', 'Kundennummer', 'Datum', 'Bauvorhaben', 'Zahlungsbedingungen'],
    table: { columns: ['Pos.', 'Menge', 'Einheit', 'Bezeichnung', 'Einzelpreis', 'Gesamtpreis'], rows: 3 },
    rows: [
      fixtureLine(40, SENDER),
      fixtureLine(80, 'Herrn'),
      fixtureLine(94, 'Max Mustermann'),
      fixtureLine(108, 'Birkenallee 3'),
      fixtureLine(122, '54321 Beispielhausen'),
      title(170, 'Angebot'),
      fixtureRow(200, [50, 'Angebotsnummer: AN-2026-0815'], [330, 'Datum: 03.12.2026']),
      fixtureRow(214, [50, 'Kundennummer: 10023'], [330, 'Bauvorhaben: Birkenallee 3']),
      fixtureLine(244, 'Sehr geehrter Herr Mustermann, wir bieten Ihnen an:'),
      ...[
        ['Pos.', 'Menge', 'Einheit', 'Bezeichnung', 'Einzelpreis', 'Gesamtpreis'],
        ['1', '1', 'Stk', 'Gas-Brennwerttherme 24 kW', '4.250,00 €', '4.250,00 €'],
        ['2', '12', 'lfm', 'Kupferrohr 15 mm', '8,90 €', '106,80 €'],
        ['3', '6', 'Std', 'Montage', '68,00 €', '408,00 €'],
      ].map((cells, index) =>
        fixtureRow(
          274 + index * 18,
          ...cells.map((text, column) => [[50, 85, 130, 175, 400, 480][column] ?? 0, text] as const),
        ),
      ),
      fixtureRow(352, [175, 'Netto'], [480, '4.764,80 €']),
      fixtureRow(366, [175, 'zzgl. 19% MwSt.'], [480, '905,31 €']),
      fixtureRow(380, [175, 'Brutto'], [480, '5.670,11 €']),
      fixtureLine(410, 'Zahlungsbedingungen: 14 Tage netto, 2% Skonto bei Zahlung innerhalb von 7 Tagen.'),
      fixtureLine(440, 'Mit freundlichen Grüßen'),
      fixtureLine(454, 'gez. Erika Musterfrau'),
      fixtureLine(800, CONTACT),
    ],
  },
  {
    name: 'rechnung',
    type: 'rechnung',
    labels: ['Name', 'Firma', 'Rechnungsnummer', 'Rechnungsdatum', 'Datum', 'Zahlungsziel'],
    table: { columns: ['Pos.', 'Menge', 'Einheit', 'Bezeichnung', 'Einzelpreis', 'Gesamtpreis'], rows: 1 },
    rows: [
      fixtureLine(40, SENDER),
      fixtureRow(66, [50, 'Name:'], [200, 'Kunde Rohr']),
      fixtureRow(80, [50, 'Firma:'], [200, 'Material Wasser Rohr']),
      fixtureLine(94, 'Am Lindenweg 12, 12345 Bogen'),
      title(140, 'Rechnung'),
      fixtureRow(170, [50, 'Rechnungsnummer: RE-2026-0311'], [330, 'Rechnungsdatum: 04.12.2026']),
      fixtureLine(190, 'Holz: Wartung der Heizungsanlage'),
      ...[
        ['Pos.', 'Menge', 'Einheit', 'Bezeichnung', 'Einzelpreis', 'Gesamtpreis'],
        ['1', '1', 'Psch.', 'Wartung Gas-Brennwerttherme', '189,00 €', '189,00 €'],
      ].map((cells, index) =>
        fixtureRow(
          220 + index * 18,
          ...cells.map((text, column) => [[50, 85, 130, 175, 400, 480][column] ?? 0, text] as const),
        ),
      ),
      fixtureRow(256, [50, 'Datum'], [175, '12.12.2026']),
      fixtureRow(270, [175, 'Netto'], [480, '189,00 €']),
      fixtureRow(284, [175, 'zzgl. 19% MwSt.'], [480, '35,91 €']),
      fixtureRow(298, [175, 'Gesamtbetrag'], [480, '224,91 €']),
      fixtureLine(314, 'Zahlungsziel: 14 Tage'),
      fixtureLine(344, 'gez. Brückner-Lehnhoff'),
    ],
  },
  {
    name: 'regiebericht',
    type: 'regiebericht',
    labels: ['Kunde', 'Baustelle', 'Datum', 'Material'],
    table: { columns: ['Datum', 'Monteur', 'von', 'bis', 'Pause', 'Std.', 'Leistung'], rows: 2 },
    rows: [
      fixtureLine(40, SENDER),
      title(80, 'Regiebericht Nr. RB-2026-117'),
      fixtureLine(110, 'Kunde: Familie Koch, Am Ring 12-14, 01234 Essen'),
      fixtureLine(124, 'Baustelle: Mehrfamilienhaus Lindenweg 12'),
      fixtureLine(138, 'Datum: 02.12.2026'),
      ...[
        ['Datum', 'Monteur', 'von', 'bis', 'Pause', 'Std.', 'Leistung'],
        ['01.12.2026', 'Max Mustermann', '07:30', '16:00', '0:30', '8,0', 'Heizkörper montiert'],
        ['02.12.2026', 'Erika Musterfrau', '07:30', '12:00', '0:00', '4,5', 'Rohrleitung erneuert'],
      ].map((cells, index) =>
        fixtureRow(
          170 + index * 18,
          ...cells.map((text, column) => [[50, 115, 230, 270, 310, 350, 390][column] ?? 0, text] as const),
        ),
      ),
      fixtureLine(240, 'Material: Kupferrohr 15 mm, 4 Stk Pressfitting'),
      fixtureLine(280, 'Unterschrift Kunde: Thomas Koch'),
    ],
  },
  {
    name: 'wartungsvertrag',
    type: 'wartungsvertrag',
    labels: ['Anlage', 'Vertragsbeginn', 'Laufzeit', 'Intervall', 'Kündigungsfrist', 'Wartungspauschale'],
    table: null,
    rows: [
      title(60, 'Wartungsvertrag Nr. WV-2026-042'),
      fixtureLine(100, `zwischen ${SENDER.replaceAll(' ·', ',')}`),
      fixtureLine(114, 'und Frau Erika Musterfrau, Birkenallee 3, 54321 Beispielhausen'),
      fixtureLine(150, 'Anlage: Gas-Brennwertkessel, Baujahr 2019'),
      fixtureLine(164, 'Vertragsbeginn: 01.01.2027'),
      fixtureLine(178, 'Laufzeit: 12 Monate'),
      fixtureLine(192, 'Intervall: jährlich'),
      fixtureLine(206, 'Kündigungsfrist: 3 Monate zum Jahresende'),
      fixtureLine(220, 'Wartungspauschale: 189,00 € zzgl. MwSt.'),
      fixtureLine(260, 'Musterstadt, 03.12.2026'),
      fixtureRow(300, [50, 'Unterschrift Auftraggeber'], [330, 'Unterschrift Auftragnehmer']),
    ],
  },
  {
    name: 'ausschreibung',
    type: 'ausschreibung',
    labels: ['Vergabenummer', 'Bauvorhaben', 'Ansprechpartner'],
    table: { columns: ['OZ', 'Menge', 'Einheit', 'Kurztext', 'Einheitspreis', 'Gesamtpreis'], rows: 2 },
    rows: [
      title(60, 'Leistungsverzeichnis'),
      fixtureLine(90, 'Vergabenummer: VG-2026-0042'),
      fixtureLine(104, 'Bauvorhaben: Sanierung Schule Lindenweg 12, 12345 Musterstadt'),
      ...[
        ['OZ', 'Menge', 'Einheit', 'Kurztext', 'Einheitspreis', 'Gesamtpreis'],
        ['01.0010', '3', 'Stk', 'Heizkörper liefern und montieren', '..........', '..........'],
        ['01.0020', '45', 'lfm', 'Kupferrohr 18 mm verlegen', '..........', '..........'],
      ].map((cells, index) =>
        fixtureRow(
          140 + index * 18,
          ...cells.map((text, column) => [[50, 100, 145, 190, 420, 500][column] ?? 0, text] as const),
        ),
      ),
      fixtureLine(220, 'Ansprechpartner: Herr Max Mustermann, Tel. 0123 456789'),
      fixtureLine(234, 'Angebotsabgabe bis 15.01.2027, 10:00 Uhr'),
    ],
  },
];

/** Every made-up value that must never appear in the probe's output. */
export const MADE_UP_VALUES: readonly string[] = [
  'Mustermann',
  'Kamin',
  'Material Wasser',
  'Kunde Rohr',
  'Wasser Rohr',
  'Bogen',
  'RE-2026',
  '224,91',
  'Musterfrau',
  'Erika',
  'Max ',
  'Koch',
  'Thomas',
  'Klaus',
  'Brückner',
  'Lehnhoff',
  'Sonnenberg',
  'Musterstadt',
  'Beispielhausen',
  'Beispielstadt',
  'Essen',
  'Lindenweg',
  'Birkenallee',
  'Berliner',
  'Hauptstr',
  'Am Ring',
  'Schule',
  'Jahresende',
  '12345',
  '54321',
  '01234',
  '98765',
  '456789',
  '1234567',
  '65 43 21',
  '10023',
  '0815',
  'RB-2026',
  'WV-2026',
  'VG-2026',
  '2026',
  '2027',
  'example',
  '@',
  'DE89',
  '3704',
  '4.250',
  '189,00',
  '905,31',
];

/** The font size of a row that names none. */
const FONT_SIZE = 10;

/** The fixture as one A4 page for the PDF writer. */
export function fixturePdfPage(fixture: FixtureDocument): PdfPage {
  return {
    width: 595,
    height: 842,
    texts: fixture.rows.flatMap(({ y, size = FONT_SIZE, cells }) =>
      cells.map(([x, text]) => ({ x, y, size, text })),
    ),
  };
}
