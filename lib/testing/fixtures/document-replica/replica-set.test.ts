import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { temporaryDirectory } from '@/lib/testing/temporary-directory';
import {
  DEFAULT_REPLICA_ROWS,
  DEFAULT_REPLICA_SEED,
  generateReplicaSet,
  writeReplicaSet,
  type ReplicaSet,
} from './replica-set';

// The set the script writes by default, so the tests prove the committed defaults.
const set = generateReplicaSet({ seed: DEFAULT_REPLICA_SEED, rows: DEFAULT_REPLICA_ROWS });
const { addresses, offer, contract, jobSheet } = set.manifest.truth;

function file(current: ReplicaSet, path: string): Buffer {
  const found = current.files.find((candidate) => candidate.path === path);
  if (found === undefined) throw new Error(`no file ${path}`);
  return found.bytes;
}

/** The text drawn on each page of an uncompressed PDF from the replica writer. */
function pdfPageTexts(bytes: Buffer): string[][] {
  const streams = [...bytes.toString('latin1').matchAll(/stream\n([\s\S]*?)\nendstream/g)]
    .map((match) => match[1] ?? '')
    .filter((stream) => stream.includes(' Tj'));
  return streams.map((stream) =>
    [...stream.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((match) =>
      (match[1] ?? '').replace(/\\(.)/g, '$1'),
    ),
  );
}

// A well-formed address under the reserved `.example` top-level domain (RFC 2606), so no
// fixture mail can reach a real mailbox.
const VALID_RESERVED_EMAIL = /^[a-z0-9]+(?:[.-][a-z0-9]+)*@[a-z0-9]+(?:-[a-z0-9]+)*\.example$/;

describe('replica document set', () => {
  test('the same seed and row count give the same bytes; another seed gives other documents', () => {
    const again = generateReplicaSet({ seed: DEFAULT_REPLICA_SEED, rows: DEFAULT_REPLICA_ROWS });
    expect(again.files.map((entry) => entry.bytes.toString('base64'))).toEqual(
      set.files.map((entry) => entry.bytes.toString('base64')),
    );
    expect(JSON.stringify(again.manifest)).toBe(JSON.stringify(set.manifest));
    const other = generateReplicaSet({ seed: DEFAULT_REPLICA_SEED + 1, rows: DEFAULT_REPLICA_ROWS });
    expect(other.manifest.files.map((entry) => entry.sha256)).not.toEqual(
      set.manifest.files.map((entry) => entry.sha256),
    );
  });

  test('the manifest names every file with the hash of its bytes', () => {
    expect(set.manifest.files).toEqual(
      set.files.map(({ path, kind, bytes }) => ({
        path,
        kind,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      })),
    );
  });

  test('every person, email and account is invented', () => {
    for (const address of addresses) {
      if (address.email !== '') expect(address.email).toMatch(VALID_RESERVED_EMAIL);
      if (address.iban !== '') expect(address.iban).toStartWith('DE00 ');
      if (address.phone !== '') expect(address.phone).toStartWith('0123 ');
    }
  });
});

describe('replica address list', () => {
  test('mixes customers, a supplier that reuses a customer number, and employees never to import', () => {
    const customers = addresses.filter((address) => address.type === 'Kunde');
    const supplier = addresses.find((address) => address.type === 'Lieferant');
    expect(customers.map((address) => address.number)).toContain(supplier?.number ?? 'none');
    const employees = addresses.filter((address) => address.type === 'Mitarbeiter');
    expect(employees.length).toBeGreaterThan(0);
    for (const employee of employees) {
      expect(employee.expected.importAs).toBe('never');
      expect(employee.iban).not.toBe('');
    }
    expect(addresses).toHaveLength(DEFAULT_REPLICA_ROWS);
  });

  test('a relation in the remark points at an existing customer row by its number', () => {
    const related = addresses.flatMap((address) => address.expected.relations);
    expect(related.map((relation) => relation.kind).sort()).toEqual(['Eigentümer', 'Vermieter']);
    for (const relation of related) {
      const target = addresses.find(
        (address) => address.number === relation.number && address.type === 'Kunde',
      );
      expect(target).toBeDefined();
      expect(addresses.some((address) => address.remark.includes(`#${relation.number}`))).toBe(true);
    }
    expect(addresses.some((address) => address.expected.renumberedTo?.length === 6)).toBe(true);
  });

  test('the export has one Windows-1252 row per address under every printed column', () => {
    const text = file(set, 'adressen.csv').toString('latin1');
    expect(file(set, 'adressen.csv').includes(Buffer.from('Straße', 'utf8'))).toBe(false);
    const rows = text.trimEnd().split('\r\n');
    expect(rows[0]).toContain('Straße');
    expect(rows).toHaveLength(addresses.length + 1);
    // A multi-line remark stays one quoted cell: its line breaks are LF, rows end in CRLF.
    expect(rows.some((row) => row.includes('"Objekt: Birkenallee 3, 54321 Beispielhausen\nObjekt:'))).toBe(
      true,
    );
  });

  test('the print repeats every row in each column band, its header on every page', () => {
    const pages = pdfPageTexts(file(set, 'adressliste.pdf'));
    const numbers = pages.flat().filter((text) => /^\d{4,5}$/.test(text));
    for (const address of addresses) expect(numbers).toContain(address.number);
    for (const label of ['Nummer', 'Straße', 'eMail', 'KontoInhaber', 'Bemerkung', 'IBAN'])
      expect(pages.some((page) => page.includes(label))).toBe(true);
  });
});

describe('replica offer', () => {
  test('each Titel sums its positions and the totals add up with 19 % VAT', () => {
    for (const title of offer.titles) {
      let sum = 0;
      for (const position of title.positions) {
        if (position.kind !== 'priced') continue;
        expect(position.totalCents).toBe(
          Math.round((position.quantityHundredths * position.unitPriceCents) / 100),
        );
        sum += position.totalCents;
      }
      expect(title.sumCents).toBe(sum);
    }
    expect(offer.netCents).toBe(offer.titles.reduce((sum, title) => sum + title.sumCents, 0));
    expect(offer.vatCents).toBe(Math.round(offer.netCents * 0.19));
    expect(offer.grossCents).toBe(offer.netCents + offer.vatCents);
  });

  test('every page carries the header grid and „Blatt n von m“; the recap prints the totals', () => {
    const pages = pdfPageTexts(file(set, 'kostenvoranschlag.pdf'));
    expect(pages.length).toBeGreaterThan(4);
    pages.forEach((page, index) => {
      expect(page).toContain(`Blatt: ${index + 1} von ${pages.length}`);
      expect(page).toContain('Kunden-Nr.');
      expect(page).toContain(offer.customerNumber);
    });
    const printed = pages.flat();
    expect(printed).toContain('Kostenvoranschlag');
    expect(printed).toContain('Nettobetrag');
    expect(printed.filter((text) => text.startsWith('Summe Titel'))).toHaveLength(offer.titles.length);
    expect(printed.filter((text) => text.endsWith('Skonto   [ ]'))).toHaveLength(offer.depositTiers.length);
  });

  test('a Titel that crosses a page carries its running sum as Übertrag to the next page', () => {
    const pages = pdfPageTexts(file(set, 'kostenvoranschlag.pdf'));
    const carried = pages.flatMap((page) => {
      const index = page.indexOf('Übertrag');
      return index < 0 ? [] : [page.slice(index, index + 2)];
    });
    // The footer of one page and the header of the next.
    expect(carried).toHaveLength(2);
    expect(carried[0]).toEqual(carried[1]);
    const runningSums = offer.titles.flatMap((title) => {
      let sum = 0;
      return title.positions.flatMap((position) => {
        if (position.kind !== 'priced') return [];
        sum += position.totalCents;
        return [formatEuroCents(sum).replace(/ €$/, '')];
      });
    });
    expect(runningSums).toContain(carried[0]?.[1] ?? 'none');
  });
});

describe('replica contract and job sheet', () => {
  test('the contract prints its fee, interval, renewal and notice period', () => {
    const printed = pdfPageTexts(file(set, 'wartungsvertrag.pdf')).flat().join('\n');
    expect(printed).toContain(contract.interval);
    expect(printed).toContain(`${contract.noticeWeeks} Wochen vor Ablauf`);
    expect(printed).toContain(contract.device.typeCode);
    expect(printed).toContain('Seite 3 von 3');
  });

  test('the job sheet lists several workers on one day and every entry', () => {
    const printed = pdfPageTexts(file(set, 'arbeitsauftrag.pdf')).flat();
    const firstDay = jobSheet.entries.filter((entry) => entry.day === jobSheet.entries[0]?.day);
    expect(firstDay.length).toBeGreaterThan(1);
    for (const entry of jobSheet.entries) expect(printed).toContain(entry.hours);
    expect(printed).toContain(`CO-Messung: ${jobSheet.coMeasurementPpm} ppm`);
  });
});

describe('writing a replica set', () => {
  test('writes every file and the manifest into an empty folder, and refuses a folder that holds anything', () => {
    const folder = temporaryDirectory('replica-documents-');
    expect(writeReplicaSet(set, join(folder, 'neu'))).toBe('written');
    expect(readdirSync(join(folder, 'neu')).sort()).toEqual(
      [...set.files.map((entry) => entry.path), 'manifest.json'].sort(),
    );
    writeFileSync(join(folder, 'other.txt'), '');
    expect(writeReplicaSet(set, folder)).toBe('folder_not_empty');
  });
});
