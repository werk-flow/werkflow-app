// check:changed scans apps/mobile/src/{report,sending}-messages.ts
// check:changed scans apps/mobile/src/reports/report-fields.ts
// check:changed scans components/{auftraege/artifacts,mitarbeiter,service,shared,zeiterfassung}/*.{ts,tsx}
import { expect, test } from 'bun:test';
import { germanSourceWords, sourceWords } from './source-words';

// The phone's Arbeitsnachweis says the web's words for the same form and the same drafts. When one side
// changes, this fails: change the other side too, or name the phone's new sentence as its own.

const WEB = [
  'auftraege/artifacts/device-draft-keeper.tsx',
  'auftraege/artifacts/device-draft-list.tsx',
  'auftraege/artifacts/work-artifact-change-work-fields.tsx',
  'auftraege/artifacts/work-artifact-detail.tsx',
  'auftraege/artifacts/work-artifact-dialog.tsx',
  'auftraege/artifacts/work-artifact-form.tsx',
  'auftraege/artifacts/work-artifact-kind-fields.tsx',
  'auftraege/artifacts/work-artifact-photo-field.tsx',
  'auftraege/artifacts/device-drafts.tsx',
  // Sentences of any form.
  'mitarbeiter/employment-condition-format.ts',
  'mitarbeiter/responsibility-summary-section.tsx',
  'service/equipment-form-state.ts',
  'service/maintenance-due-action-dialog.tsx',
  'shared/confirm-action-dialog.tsx',
  'zeiterfassung/time-correction-dialog-facts.ts',
].map((name) => `components/${name}`);

/** The phone's own sentences: the start of each, up to where it is unmistakable. */
const PHONES_OWN = [
  'Ein Arbeitsnachweis wurde nicht übertragen.',
  'Arbeitsnachweis öffnen',
  'Angefangene Arbeitsnachweise',
  'Bitte gib die Zeit in ganzen Minuten an.',
  'Bitte prüfe diese Angabe.',
  'Auf diesem Gerät gespeichert',
  'Übertragen wird der Arbeitsnachweis erst',
  'Der Entwurf konnte nicht auf diesem Gerät gespeichert werden. Deine letzte Eingabe',
  'Aus der Galerie wählen',
  'WerkFlow darf die Kamera nicht nutzen.',
  'Das Foto konnte nicht auf diesem Gerät gespeichert werden.',
  'Es ist schon übertragen und bleibt in den Dokumenten',
  'Jedes Foto bleibt auf diesem Gerät, bis es übertragen ist.',
  'fehlt auf diesem Gerät. Entferne es und speichere den Entwurf.',
  'fehlt auf diesem Gerät. Entferne es,',
  'wurde nicht angenommen. Sende es erneut',
  'Schon übertragene Fotos bleiben in den Dokumenten',
  'Der Entwurf liegt jetzt beim Auftrag.',
  'Antwort fehlt noch',
  'Der Entwurf ist abgeschickt.',
  'Der Entwurf wartet, bis jedes seiner Fotos',
  'Lass die App offen, bis alles übertragen ist.',
  'Wird übertragen, sobald du wieder Netz hast und die App offen ist.',
  'Etwas, worauf sich der Entwurf bezogen hat, gibt es nicht mehr.',
  'Der Entwurf wurde so nicht angenommen.',
  'Du löschst auch die Kundenentscheidung',
  'Der Entwurf und die Kundenentscheidung bleiben',
];

/** Words the web writes around a value, and how they stand there. */
const WRITTEN_APART: Record<string, string> = {
  'Keine Vorschau': ': keine Vorschau',
  Übertragen: 'Nicht übertragen',
};

const web = new Set(WEB.flatMap((file) => [...sourceWords(file)]));
const isOwn = (words: string): boolean => PHONES_OWN.some((start) => words.startsWith(start));
const phone = ['report-messages', 'sending-messages', 'reports/report-fields'].flatMap((name) =>
  germanSourceWords(`apps/mobile/src/${name}.ts`),
);

test('every word of the phone’s Arbeitsnachweis is the web’s, or named as the phone’s own', () => {
  expect(phone.length).toBeGreaterThan(90);
  expect(phone.filter((words) => !isOwn(words) && !web.has(WRITTEN_APART[words] ?? words))).toEqual([]);
});

test('no sentence is named the phone’s own that the phone no longer says, or that the web says too', () => {
  expect(PHONES_OWN.filter((start) => !phone.some((words) => words.startsWith(start)))).toEqual([]);
  expect([...web].filter(isOwn)).toEqual([]);
});
