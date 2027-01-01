// check:changed scans apps/mobile/src/material-messages.ts
// check:changed scans components/settings/document-profile-draft.ts
// check:changed scans components/inventar/*material*.{ts,tsx}
import { expect, test } from 'bun:test';
import { sourceWords, germanSourceWords } from './source-words';

// The phone books material in the web's words. When one side changes, this fails: change the other side
// too, or name the phone's new sentence as its own.

const WEB = [
  'components/inventar/job-material-dialog-model.ts',
  'components/inventar/job-material-dialog-row.tsx',
  'components/inventar/job-material-item-picker.tsx',
  'components/inventar/job-material-line-row.tsx',
  'components/inventar/job-material-selection-dialog.tsx',
  'components/inventar/job-materials-header.tsx',
  'components/inventar/material-movement-pill.tsx',
  'components/ui/quantity-stepper.tsx',
  'components/settings/document-profile-draft.ts',
];

/** The phone's own sentences: the start of each, up to where it is unmistakable. */
const PHONES_OWN = [
  // From the signed-off picture.
  'Position',
  'Zurück zum Einsatz',
  'Ob im Lager genug liegt,',
  'Dieser Artikel hat in keinem Lager Bestand.',
  'Dein Gerät kennt noch kein Lager.',
  'Ohne Netz siehst du nur das Material dieses Auftrags',
  'Suche nach einem Artikel, um ihn zu entnehmen.',
  'Wartet auf die Entnahme',
  'Auf diesem Gerät gespeichert.',
  'Neu buchen',
  'Den Auftrag, die Position, den Artikel oder das Lager gibt es',
  'Das Büro hat die Position, den Artikel oder das Lager inzwischen geändert.',
  'Diese Buchung wurde schon mit anderen Angaben übertragen.',
  'Buchung löschen?',
  'Was du danach auf diese Entnahme gebucht hast,',
  ': Eine Materialbuchung wurde nicht übertragen.',
  'Übertragung gestoppt',
  'Du hattest vorübergehend keinen Zugriff.',
  'von diesem Gerät gelöscht. Prüfe die Mengen,',
  ': Die Übertragung einer Materialbuchung wurde gestoppt.',
];
/** What the web writes around a value, with the list's length from its own constant. */
const WRITTEN_APART: Record<string, string> = {
  'Es werden höchstens 50 Artikel angezeigt. Suche nach Name, SKU, Hersteller oder Barcode, um weitere zu finden.':
    'Artikel angezeigt. Suche nach Name, SKU, Hersteller oder Barcode, um weitere zu finden.',
};

const web = new Set(WEB.flatMap((file) => [...sourceWords(file)]));
const isOwn = (words: string): boolean => PHONES_OWN.some((start) => words.startsWith(start));

test('every sentence of the phone’s material is the web’s, or named as the phone’s own', () => {
  const phone = germanSourceWords('apps/mobile/src/material-messages.ts');
  expect(phone.length).toBeGreaterThan(40);
  expect(phone.filter((words) => !isOwn(words) && !web.has(WRITTEN_APART[words] ?? words))).toEqual([]);
  expect(PHONES_OWN.filter((start) => !phone.some((words) => words.startsWith(start)))).toEqual([]);
});
