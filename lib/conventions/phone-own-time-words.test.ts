// check:changed scans apps/mobile/src/own-time-messages.ts
// check:changed scans app/(app)/zeiterfassung/zeitkonto/page.tsx
// check:changed scans components/zeiterfassung/{entry-history*,time-area-frame,time-account-overview-lists}.tsx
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
  'components/zeiterfassung/time-account-overview-lists.tsx',
];

/** The phone's own sentences, whole. */
const PHONES_OWN = [
  'Nicht berechnet',
  'In diesem Zeitraum hast du keine Zeiten erfasst.',
  'Sobald du die Zeiterfassung startest, stehen deine Zeiten hier.',
  'Du bist offline. Deine Zeiten und dein Zeitkonto stehen hier, sobald du wieder Empfang hast.',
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
