// check:changed scans apps/mobile/src/{report,sending,decision}-messages.ts
// check:changed scans apps/mobile/src/reports/report-fields.ts
// check:changed scans components/{auftraege/artifacts,mitarbeiter,service,shared,zeiterfassung}/*.{ts,tsx}
// check:changed scans lib/ui/field-validation.ts
import { expect, test } from 'bun:test';
import { germanSourceWords, sourceWords } from './source-words';

// The phone's Arbeitsnachweis says the web's words for the same form and the same drafts. When one side
// changes, this fails: change the other side too, or name the phone's new sentence as its own.

const WEB = [
  'auftraege/artifacts/work-artifact-customer-decision.tsx',
  'auftraege/artifacts/use-work-artifact-customer-actions.ts',
  'auftraege/artifacts/signature-pad.tsx',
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
  'Unterschrift einholen',
  'Warte, bis alle Eingaben',
  'Der Arbeitsnachweis oder die Anmeldung',
  'fehlt oder wurde nicht angenommen. Entferne',
  'Wenn die Kundin oder der Kunde nichts sagen',
  'Version 1',
  'Unterschrift starten',
  'Ohne Unterschrift fortfahren',
  'Noch nicht unterschrieben',
  'Neu zeichnen',
  'Übernehmen',
  'Die Unterschrift konnte nicht übernommen werden.',
  'Erneut speichern',
  'Die Kundenentscheidung konnte nicht auf diesem Gerät',
  'Zurück zum Entwurf',
  'Ohne Aussage zurück zum Entwurf',
  'Eingaben verwerfen?',
  'Alle Eingaben zur Kundenentscheidung gehen verloren.',
  'Bitte das Gerät zurückgeben.',
  'Bitte den Namen angeben.',
  'Bitte einen Namen mit mindestens 2 Zeichen angeben.',
  'Bitte den Bezug zum Kunden angeben.',
  'Bitte eine Entscheidung wählen.',
  'Bitte eine Begründung mit mindestens 3 Zeichen angeben.',
  'Bitte diese Angabe prüfen.',
  'Bitte die markierten Angaben prüfen.',
  'Ein Zeichen lässt sich nicht speichern.',
  'Wechsle zu „',
  '“ und prüfe das Feld „',
  'Zurück zu den Arbeitsnachweisen',
  'Die Kundenentscheidung wartet',
  'Eine Kundenentscheidung wurde nicht übertragen.',
  'Kundenentscheidung erneut senden',
  'Nach sieben Tagen musst du die Kundenentscheidung',
  'Entwurf ändern',
  'Kundenentscheidung löschen?',
  'Du löschst die Kundenentscheidung',
  'Ein Foto fehlt oder wurde nicht angenommen.',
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
  'Du hast keinen Zugriff mehr auf diesen Auftrag.':
    'Du hast keinen Zugriff mehr auf diesen Auftrag. Der Entwurf wird nicht übertragen und am',
  'Ohne Unterschrift': 'Ohne Unterschrift erfasst',
  'Keine Vorschau': ': keine Vorschau',
  Übertragen: 'Nicht übertragen',
};

const web = new Set([...WEB, 'lib/ui/field-validation.ts'].flatMap((file) => [...sourceWords(file)]));
const isOwn = (words: string): boolean => PHONES_OWN.some((start) => words.startsWith(start));
const phone = ['decision-messages', 'report-messages', 'sending-messages', 'reports/report-fields'].flatMap(
  (name) => germanSourceWords(`apps/mobile/src/${name}.ts`),
);

test('every word of the phone’s Arbeitsnachweis is the web’s, or named as the phone’s own', () => {
  expect(phone.length).toBeGreaterThan(90);
  expect(phone.filter((words) => !isOwn(words) && !web.has(WRITTEN_APART[words] ?? words))).toEqual([]);
});

test('no sentence is named the phone’s own that the phone no longer says, or that the web says too', () => {
  expect(PHONES_OWN.filter((start) => !phone.some((words) => words.startsWith(start)))).toEqual([]);
  expect([...web].filter(isOwn)).toEqual([]);
});
