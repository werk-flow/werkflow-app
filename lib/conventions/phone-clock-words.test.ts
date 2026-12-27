// check:changed scans apps/mobile/src/{clock-messages,messages}.ts
// check:changed scans components/{clock-*,job-picker-modal*,time-activity-status-notice}.tsx
import { expect, test } from 'bun:test';
import ts from 'typescript';
import { parseProductSource } from './product-sources';

// The phone's clock says the web's sentences word for word. When one side changes, this fails: change the
// other side too, or name the phone's new sentence as its own.

const WEB = [
  'clock-action-list',
  'clock-fab',
  'clock-offline',
  'clock-unsent-events',
  'clock-unsent-list',
  'job-picker-modal',
  'job-picker-modal-options',
  'time-activity-status-notice',
].map((name) => `components/${name}.tsx`);

/** The phone's own sentences: the start of each, up to where it is unmistakable. */
const PHONES_OWN = [
  'Wähle nach der nächsten Anmeldung wieder diese Organisation aus',
  'wenn du dich hier wieder anmeldest und diese Organisation auswählst',
  'Für eine Organisation, auf die du keinen Zugriff mehr hast',
  'Wird bearbeitet',
  'Deine Zeit ist noch nicht gespeichert.',
  'Diese Erfassung kannst du nur im Browser prüfen',
  'Im Browser öffnen',
  'Du kannst die Zeiterfassung gerade nicht im Browser öffnen.',
  'Auf diesem Gerät liegen noch Zeiten, die nicht erfasst wurden.',
  'Zeitkorrektur im Browser beantragen',
  'Die Uhr deines Geräts geht falsch. Stelle sie auf automatisch, dann',
  'Die Uhr deines Geräts geht falsch. Stelle sie auf automatisch, sonst',
  'Eine Zeit auf diesem Gerät stammt aus einer anderen App-Version. Aktualisiere',
  'Eine Zeit auf diesem Gerät stammt aus einer anderen App-Version. Alle',
  'Die gespeicherte Uhr auf diesem Gerät stammt aus einer anderen App-Version.',
  'Die Uhr deines Geräts ging beim Senden falsch',
  'Wartet auf Update',
  'Deine Zeiten sind auf diesem Gerät gespeichert und werden nach dem Update gesendet.',
  'Nach dem Update kannst du die Zeiten erneut senden.',
  'Diese Zeiten warten seit mehr als 7 Tagen. Erst nach dem Update',
  'Diese Zeiten gehören zu einer anderen Organisation. Aktualisiere zuerst die App.',
];

/** A sentence the web writes around a value, and the web's parts of it. */
const WRITTEN_APART: Record<string, string[]> = {
  'Notiere dir die Zeiten unten.': ['Notiere dir die Zeiten', 'unten'],
};

/** The words of a source: its literals, the parts of its templates and its JSX text. */
function wordsOf(file: string): Set<string> {
  const words = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateLiteralToken(node))
      words.add(node.text.replace(/\s+/g, ' ').trim());
    ts.forEachChild(node, visit);
  };
  visit(parseProductSource(file));
  return words;
}

const web = new Set(WEB.flatMap((file) => [...wordsOf(file)]));
/** German text, not a key such as `pending` or `de-DE`. */
const phone = [...wordsOf('apps/mobile/src/clock-messages.ts')].filter(
  (words) => /[a-zäöüß]{2}/.test(words) && (/^[A-ZÄÖÜ]/.test(words) || words.includes(' ')),
);
const isOwn = (words: string): boolean => PHONES_OWN.some((start) => words.startsWith(start));

test('every sentence of the phone’s clock is the web’s, or named as the phone’s own', () => {
  expect(phone.length).toBeGreaterThan(30);
  const unknown = phone.filter(
    (words) => !isOwn(words) && !(WRITTEN_APART[words] ?? [words]).every((part) => web.has(part)),
  );
  expect(unknown).toEqual([]);
});

test('no sentence is named the phone’s own that the phone no longer says, or that the web says too', () => {
  expect(PHONES_OWN.filter((start) => !phone.some((words) => words.startsWith(start)))).toEqual([]);
  expect([...web].filter(isOwn)).toEqual([]);
});

test('an end that failed before a sign-out says the web’s sentence', () => {
  const failed = 'Die Erfassung konnte nicht beendet werden. Bitte versuche es erneut.';
  expect([wordsOf('apps/mobile/src/messages.ts').has(failed), web.has(failed)]).toEqual([true, true]);
});
