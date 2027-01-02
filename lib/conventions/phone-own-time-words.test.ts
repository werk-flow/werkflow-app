// check:changed scans apps/mobile/src/own-time-messages.ts
// check:changed scans app/(app)/zeiterfassung/zeitkonto/page.tsx
// check:changed scans components/zeiterfassung/{entry-history*,time-area-frame,time-account-overview-lists,time-correction-dialog*}.tsx
// check:changed scans components/zeiterfassung/{time-correction-dialog-*,use-time-correction-dialog}.ts
// check:changed scans components/auftraege/artifacts/work-artifact-action-panel.tsx
// check:changed scans lib/time-corrections/{messages,types}.ts
import { expect, test } from 'bun:test';
import { germanSourceWords, sourceWords } from './source-words';

// The phone's own time and Zeitkonto say the web's sentences word for word. When one side changes, this
// fails: change the other side too, or name the phone's new sentence as its own.

const WEB = [
  'components/zeiterfassung/time-area-frame.tsx',
  'app/(app)/zeiterfassung/zeitkonto/page.tsx',
  'components/zeiterfassung/entry-history.tsx',
  'components/zeiterfassung/entry-history-activities.tsx',
  'components/zeiterfassung/entry-history-row-action.tsx',
  'components/zeiterfassung/entry-history-skeleton.tsx',
  'components/zeiterfassung/time-account-overview-lists.tsx',
  'components/zeiterfassung/time-correction-dialog.tsx',
  'components/zeiterfassung/time-correction-dialog-facts.ts',
  'components/zeiterfassung/time-correction-dialog-fields.tsx',
  'components/zeiterfassung/time-correction-dialog-send.ts',
  'components/zeiterfassung/use-time-correction-dialog.ts',
  'components/auftraege/artifacts/work-artifact-action-panel.tsx',
  'lib/time-corrections/messages.ts',
  'lib/time-corrections/types.ts',
];

/** The phone's own sentences, whole. */
const PHONES_OWN = [
  'Nicht berechnet',
  'In diesem Zeitraum hast du keine Zeiten erfasst.',
  'Sobald du die Zeiterfassung startest, stehen deine Zeiten hier.',
  'Du bist offline. Deine Zeiten und dein Zeitkonto stehen hier, sobald du wieder Empfang hast.',
  'Im Browser antworten',
  'Zum Einreichen brauchst du Empfang.',
  'Eingaben verwerfen und Zeiten neu laden',
  'Diese Zeit ist schon so erfasst. Gib die richtige Zeit an.',
  'Gerade kein Netz. Deine Angaben bleiben hier stehen. Reiche sie ein, sobald du wieder Empfang hast.',
  'Das Einreichen hat nicht geklappt, aber deine Angaben bleiben hier stehen. Tippe noch einmal auf „Zur Prüfung einreichen“.',
  'Der Eintrag hat sich geändert, oder die neue Zeit passt nicht zu deinen anderen Zeiten. Prüfe deine Zeiteinträge und korrigiere dann erneut.',
  'Mit dieser Zeit geht die Korrektur nicht. Das Ende muss nach dem Beginn liegen, und keine Zeit darf in der Zukunft liegen.',
  'Diesen Eintrag kannst du nicht korrigieren. Wende dich an dein Büro.',
];

const web = new Set(WEB.flatMap((file) => [...sourceWords(file)]));
const phone = germanSourceWords('apps/mobile/src/own-time-messages.ts');

test('every sentence of the phone’s own time is the web’s, or named as the phone’s own', () => {
  expect(phone.length).toBeGreaterThan(25);
  expect(phone.filter((words) => !web.has(words) && !PHONES_OWN.includes(words))).toEqual([]);
});

test('no sentence is named the phone’s own that the phone no longer says, or that the web says too', () => {
  expect(PHONES_OWN.filter((words) => !phone.includes(words) || web.has(words))).toEqual([]);
});
