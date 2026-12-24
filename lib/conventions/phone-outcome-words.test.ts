// check:changed scans apps/mobile/src/outcome-messages.ts
// check:changed scans components/auftraege/lifecycle/*.tsx
import { expect, test } from 'bun:test';
import { germanSourceWords, sourceWords } from './source-words';

// The phone says what keeps a job from completing as the web does, as far as it knows as much. When one side
// changes, this fails: change the other side too, or name the phone's new sentence as its own.

const WEB = ['work-lifecycle-completion-gate-list', 'work-lifecycle-card-dialogs'].map(
  (name) => `components/auftraege/lifecycle/${name}.tsx`,
);

/** The phone's own sentences: the start of each, up to where it is unmistakable. */
const PHONES_OWN = [
  // „Deine Meldung …“ is the report itself: the web has none.
  'Einsatz abschließen',
  'Wie ist der Einsatz ausgegangen?',
  'Damit ist der Auftrag für alle abgeschlossen',
  'Der Auftrag bleibt offen. Das Büro sieht, was',
  'Der Auftrag bleibt offen. Das Büro sieht den Grund',
  'Was ist noch offen?',
  'Woran lag es?',
  'Bitte beschreibe kurz, was noch offen ist',
  'Bitte wähle einen Grund.',
  'Bitte beschreibe den Grund kurz',
  'Deine Zeit läuft weiter, bis du sie beendest.',
  'Deine Meldung konnte nicht auf diesem Gerät gespeichert werden.',
  'Meldung schon abgeschickt',
  'Du kannst sie nicht mehr ändern.',
  'Zu diesem Auftrag kannst du gerade nichts melden.',
  'Deine Meldung',
  'Ändern',
  'Auftrag im Browser öffnen',
  'Eine Meldung zu einem Einsatz wurde nicht übertragen.',
  'Meldung löschen?',
  'Das Büro erfährt dann nicht',
  'Der Auftrag ist abgeschlossen. Als Nächstes',
  'Das Büro prüft den Besuch.',
  'Hake sie im Browser',
  'Erledige den Vorgänger im Browser',
  'Erfasse ihn im Browser',
  'Ein Blocker ist offen, oder',
  'Bist du dafür zuständig',
  'Das muss das Büro klären.',
  'Eine Startvoraussetzung ist offen.',
  'Beim Senden lief noch eine Zeiterfassung',
  'Sobald sie beendet ist, kannst du abschließen.',
  'Am Auftrag ist noch etwas offen.',
  'Was es ist, siehst du im Browser.',
  'Der Auftrag lässt sich noch nicht abschließen.',
  'Der Auftrag wurde gerade von jemand anderem geändert.',
  'Du hast',
  'gemeldet, aber der Auftrag',
  '“. Deine Meldung wurde nicht übernommen.',
  'Der Auftrag war schon geschlossen',
  'von diesem Gerät gelöscht.',
  'Diesen Auftrag gibt es nicht mehr.',
  'Diese Version der App kann deine Meldung nicht lesen.',
];

const web = new Set(WEB.flatMap((file) => [...sourceWords(file)]));
const phone = germanSourceWords('apps/mobile/src/outcome-messages.ts');
const isOwn = (words: string): boolean => PHONES_OWN.some((start) => words.startsWith(start));

test('every sentence of the phone’s report is the web’s, or named as the phone’s own', () => {
  expect(phone.length).toBeGreaterThan(50);
  expect(phone.filter((words) => !isOwn(words) && !web.has(words))).toEqual([]);
});

test('no sentence is named the phone’s own that the phone no longer says, or that the web says too', () => {
  expect(PHONES_OWN.filter((start) => !phone.some((words) => words.startsWith(start)))).toEqual([]);
  expect([...web].filter(isOwn)).toEqual([]);
});
