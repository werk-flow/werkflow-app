import { expect, test } from 'bun:test';
import { foundLine, recordLine } from './tool-lines';

test('a read names the record first, even without a number or a title', () => {
  expect(
    recordLine('Auftrag', { number: 'AUF-2026-122', title: 'Abfluss reinigen' }, '/auftraege/122'),
  ).toEqual({
    summary: 'Auftrag AUF-2026-122 gelesen · Abfluss reinigen',
    source: { label: 'Auftrag AUF-2026-122', href: '/auftraege/122' },
  });
  expect(recordLine('Anfrage', { number: null, title: 'Wasser kalt' }, '/anfragen/1').summary).toBe(
    'Anfrage gelesen · Wasser kalt',
  );
  expect(recordLine('Angebot', { number: 'A-7', title: null }, '/angebote/7').summary).toBe(
    'Angebot A-7 gelesen',
  );
});

test('a search counts matches and names only the search and filters it used', () => {
  expect(foundLine(42, 'Auftrag', 'Aufträge', { suche: '', bereich: 'ohne_termin' }).summary).toBe(
    '42 Aufträge gefunden · nach „Ohne Termin“ gefiltert',
  );
  expect(
    foundLine(1, 'Auftrag', 'Aufträge', {
      suche: 'Hof',
      bereich: 'offen',
      kundeId: '00000000-0000-4000-8000-000000000001',
    }).summary,
  ).toBe('1 Auftrag gefunden · nach „Hof“ gesucht · nach „Offen“ gefiltert · auf einen Kunden eingegrenzt');
  expect(foundLine(0, 'Kunde', 'Kunden', { suche: 'Köln' }).summary).toBe(
    'Keine Kunden gefunden · nach „Köln“ gesucht',
  );
  expect(foundLine(2, 'Artikel', 'Artikel', { suche: '00000000-0000-4000-8000-000000000001' }).summary).toBe(
    '2 Artikel gefunden',
  );
  expect(foundLine(10, 'Preis', 'Preise', { suche: 'Ventil', more: true }).summary).toBe(
    '10 oder mehr Preise gefunden · nach „Ventil“ gesucht',
  );
});
