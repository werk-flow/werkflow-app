import { winAnsiBytes, writePdf, type PdfPage } from '@/lib/document-structure/pdf-writer';
import type { ReplicaAddress } from './addresses';
import { createPageFlow, type FlowRow } from './page-flow';

// The address list twice: as printed to PDF, and as a semicolon-separated
// export. The print is wider than a page, so it comes in column bands: every
// row on the pages of band 1, then every row again on the pages of band 2,
// and so on. Labels the sample masked („Adressnr.“, „Suchname“, „Typ“,
// „Mobil“, „Geändert“, „Zusatz 1–4“) are invented here.

type Column = { label: string; width: number; value: (address: ReplicaAddress) => string };

const column = (label: string, width: number, value: Column['value']): Column => ({ label, width, value });

const BANDS: readonly (readonly Column[])[] = [
  [
    column('Adressnr.', 60, (address) => address.addressNumber),
    column('Suchname', 170, (address) => address.name1.split(',')[0] ?? ''),
    column('Gruppe', 50, (address) => address.group),
    column('Nummer', 50, (address) => address.number),
    column('Typ', 70, (address) => address.type),
    column('Name', 220, (address) => address.name1),
  ],
  [
    column('Anrede', 90, (address) => address.salutation),
    column('Name1', 170, (address) => address.name1),
    column('Name2', 150, (address) => address.name2),
    column('Straße', 140, (address) => address.street),
    column('Land', 35, () => 'D'),
    column('PLZ', 45, (address) => address.postalCode),
    column('Ort', 110, (address) => address.city),
  ],
  [
    column('Telefon', 110, (address) => address.phone),
    column('Fax', 110, (address) => address.fax),
    column('eMail', 230, (address) => address.email),
    column('MwSt', 40, (address) => address.vatKey),
  ],
  [
    column('KontoInhaber', 150, (address) => address.accountHolder),
    column('Bearbeiter', 110, (address) => address.clerk),
    column('Angelegt', 110, (address) => address.createdAt),
    column('Zahlungsziel', 90, (address) => address.paymentTerm),
    column('Rabatt', 60, (address) => address.discount),
  ],
  [
    column('Briefanrede', 230, (address) => address.letterSalutation),
    column('Bemerkung', 400, (address) => address.remark),
  ],
  [
    ...([0, 1, 2, 3] as const).map((flag) =>
      column(`Zusatz ${flag + 1}`, 70, (address) => address.flags[flag]),
    ),
    column('IBAN', 200, (address) => address.iban),
    column('BIC', 100, (address) => address.bic),
    column('Internet', 200, (address) => address.website),
  ],
];

const LANDSCAPE = { width: 842, height: 595 } as const;

function bandRows(band: readonly Column[], address: ReplicaAddress): FlowRow[] {
  const cells = band.map((entry) => entry.value(address).split('\n'));
  const lines = Math.max(...cells.map((lines) => lines.length));
  return Array.from({ length: lines }, (_, line) => {
    let x = 30;
    const row: [number, string][] = [];
    band.forEach((entry, index) => {
      const text = cells[index]?.[line] ?? '';
      if (text !== '') row.push([x, text]);
      x += entry.width;
    });
    return { cells: row, size: 8, advance: 11 };
  });
}

function headerRow(band: readonly Column[]): FlowRow {
  let x = 30;
  return {
    size: 8,
    advance: 16,
    cells: band.map((entry) => {
      const cell = [x, entry.label] as const;
      x += entry.width;
      return cell;
    }),
  };
}

function addressListPages(addresses: readonly ReplicaAddress[], printedOn: string): PdfPage[] {
  return BANDS.flatMap((band) => {
    const flow = createPageFlow({ ...LANDSCAPE, top: 40, bottom: 560, pageHeader: () => [headerRow(band)] });
    flow.block([headerRow(band)]);
    for (const address of addresses) flow.block(bandRows(band, address));
    return flow.finish(() => [{ x: 30, y: 25, size: 7, text: `Adressen · gedruckt am ${printedOn}` }]);
  });
}

export function addressListPdf(addresses: readonly ReplicaAddress[], printedOn: string): Buffer {
  return writePdf(addressListPages(addresses, printedOn));
}

const quoted = (value: string) => (/[;"\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);

/** Every printed column, one row per address, Windows-1252, CRLF line ends. */
export function addressListCsv(addresses: readonly ReplicaAddress[]): Buffer {
  const columns = BANDS.flat();
  const lines = [
    columns.map((entry) => entry.label),
    ...addresses.map((address) => columns.map((entry) => quoted(entry.value(address)))),
  ].map((cells) => cells.join(';'));
  return winAnsiBytes(`${lines.join('\r\n')}\r\n`);
}
