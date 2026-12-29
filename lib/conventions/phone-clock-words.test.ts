// check:changed scans apps/mobile/src/comparison-messages.ts
// check:changed scans components/auftraege/artifacts/work-artifact-detail.tsx
// check:changed scans components/auftraege/artifacts/use-work-artifact-customer-actions.ts
// check:changed scans lib/field-sync/refusal-copy.ts
// check:changed scans apps/mobile/src/outcome-messages.ts
// check:changed scans components/auftraege/lifecycle/*.tsx
// check:changed scans apps/mobile/src/{clock-messages,messages,photos/photo-messages}.ts
// check:changed scans components/{clock-*,job-picker-modal*,time-activity-status-notice}.tsx
import { reportButton } from '@werkflow/copy/visit-outcome';
import { describe, expect, test } from 'bun:test';
import { germanSourceWords, sourceWords } from './source-words';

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
  'Zugehöriger Arbeitsschritt nicht verfügbar',
  'wurde nicht angenommen. Wenn du den Entwurf speicherst,',
  'wurde nicht angenommen. Sende den Entwurf erneut',
  'Nicht gespeicherte Fotos entfernen',
  'Diese Fotos werden nicht an den Entwurf angehängt.',
  'Wenn das Foto schon übertragen wurde,',
  'Diese Version der App kann den Entwurf nicht öffnen.',
  'Seit über 7 Tagen fehlt die Antwort.',
  'Der Entwurf und noch nicht übertragene Fotos gehen beim Löschen verloren.',
  'Die Standortdaten konnten nicht entfernt werden. Wähle ein anderes Foto.',
  'Wähle nach der nächsten Anmeldung wieder diese Organisation aus',
  'wenn du dich hier wieder anmeldest und diese Organisation auswählst',
  'Für eine oder mehrere Organisationen, auf die du keinen Zugriff mehr hast',
  '. Kläre sie mit dem jeweiligen Büro.',
  'Aktualisiere zuerst die App.',
  'Wechsle in die jeweilige Organisation und öffne dort die Uhr.',
  'Öffne dann hier die Uhr und kläre die nicht erfassten Zeiten.',
  'Wechsle zum Senden in die jeweilige Organisation.',
  'Für mindestens eine andere Organisation warten noch',
  'Wird bearbeitet',
  'Deine Zeit ist noch nicht gespeichert.',
  'Diese Erfassung kannst du nur im Browser prüfen',
  'Im Browser öffnen',
  'Du kannst die Zeiterfassung gerade nicht im Browser öffnen.',
  'Du kannst die Seite gerade nicht im Browser öffnen.',
  'Auf diesem Gerät liegen noch Zeiten, die nicht erfasst wurden.',
  'Die Erfassung konnte nicht beendet werden. Aktualisiere zuerst die App und beende dann die Erfassung.',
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

const web = new Set(WEB.flatMap((file) => [...sourceWords(file)]));
const phone = [
  ...germanSourceWords('apps/mobile/src/clock-messages.ts'),
  ...germanSourceWords('apps/mobile/src/photos/photo-messages.ts'),
];
const isOwn = (words: string): boolean => PHONES_OWN.some((start) => words.startsWith(start));

test('every sentence of the phone’s clock and photo refusal is the web’s, or named as the phone’s own', () => {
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
  expect([sourceWords('apps/mobile/src/messages.ts').has(failed), web.has(failed)]).toEqual([true, true]);
});

describe('how a visit ended', () => {
  const WEB = ['work-lifecycle-completion-gate-list', 'work-lifecycle-card-dialogs'].map(
    (name) => `components/auftraege/lifecycle/${name}.tsx`,
  );

  /** The phone's own sentences: the start of each, up to where it is unmistakable. */
  const PHONES_OWN = [
    // „Deine Meldung …“ is the report itself: the web has none.
    'Erledigt melden',
    'Teilweise erledigt melden',
    'Nicht möglich melden',
    'Eine Meldung ist auf diesem Gerät gespeichert',
    'Offene Meldungen zu Einsätzen',
    'Du kannst die Meldung nicht mehr löschen.',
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
    'Der Auftrag ist abgeschlossen.',
    'Als Nächstes folgt die Übergabe.',
    'Das Büro prüft den Besuch.',
    'Hake ihn im Browser',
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
  const phone = [
    ...germanSourceWords('apps/mobile/src/outcome-messages.ts'),
    reportButton('done'),
    reportButton('partial'),
    reportButton('not_possible'),
  ];
  const isOwn = (words: string): boolean => PHONES_OWN.some((start) => words.startsWith(start));

  test('every sentence of the phone’s report is the web’s, or named as the phone’s own', () => {
    expect(phone.length).toBeGreaterThan(50);
    expect(phone.filter((words) => !isOwn(words) && !web.has(words))).toEqual([]);
  });

  test('no sentence is named the phone’s own that the phone no longer says, or that the web says too', () => {
    expect(PHONES_OWN.filter((start) => !phone.some((words) => words.startsWith(start)))).toEqual([]);
    expect([...web].filter(isOwn)).toEqual([]);
  });
});

test('the comparison reuses the web decision notice and names phone-only wording', () => {
  const PHONES_OWN = [
    'Versionen vergleichen',
    'Unterschriebene Version',
    'Beantwortete Version',
    'Nein',
    'Die Kundenentscheidung konnte nicht gelöscht werden.',
    'Aktuelle Version',
    'Keine Angabe',
    'Foto ersetzt',
    'Foto entfernt',
    'Foto hinzugefügt',
    'Anhang hinzugefügt',
    'Anhang entfernt',
    'Anhang ersetzt',
    'Anhänge',
    'Die aktuelle Version konnte nicht geladen werden.',
    'Für den Vergleich brauchst du Netz.',
    'Das Büro hat den Arbeitsnachweis für ungültig erklärt.',
    'Die Version ist unverändert.',
    'Die Angaben in beiden Versionen sind gleich.',
    'Dem Büro überlassen',
    'Kundenentscheidung auf diesem Gerät löschen?',
    'Die bisherige Antwort und die Unterschrift',
    'Für die aktuelle Version brauchst du',
    'Ohne Antwort zurück',
    'Die neuen Eingaben gehen verloren.',
  ];
  const web = new Set([
    ...sourceWords('components/auftraege/artifacts/use-work-artifact-customer-actions.ts'),
    ...sourceWords('components/auftraege/artifacts/work-artifact-detail.tsx'),
    ...sourceWords('lib/field-sync/refusal-copy.ts'),
  ]);
  const phone = germanSourceWords('apps/mobile/src/comparison-messages.ts');
  expect(
    phone.filter((words) => !web.has(words) && !PHONES_OWN.some((start) => words.startsWith(start))),
  ).toEqual([]);
  expect(
    PHONES_OWN.filter((start) => !phone.some((words) => words.startsWith(start) && !web.has(words))),
  ).toEqual([]);
});
