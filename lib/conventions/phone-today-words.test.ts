// check:changed scans apps/mobile/src/heute-messages.ts
// check:changed scans components/{clock-*,time-activity-dialog}.tsx
// check:changed scans components/{auftraege/work-pack,dashboard,on-call,zeiterfassung}/*.{ts,tsx}
import { expect, test } from 'bun:test';
import { germanSourceWords, sourceWords } from './source-words';

// „Heute“ on the phone says the web's sentences word for word, as the clock does
// (phone-clock-words.test.ts). When one side changes, this fails: change the other side too, or name the
// phone's new sentence as its own.

const WEB = [
  'clock-action-list.tsx',
  'clock-fab.tsx',
  'auftraege/work-pack/field-work-pack-overview.tsx',
  'auftraege/work-pack/offline-today.tsx',
  'dashboard/worker-start-sections.tsx',
  'on-call/on-call-labels.ts',
  'zeiterfassung/zeiterfassung-dashboard-hero.tsx',
].map((name) => `components/${name}`);

/** The phone's own sentences: the start of each, up to where it is unmistakable. */
const PHONES_OWN = [
  'Erfassung beenden?',
  'Jetzt',
  'Stand',
  'Anruf nicht möglich',
  'Dieses Gerät konnte den Anruf nicht starten.',
  'Karte nicht geöffnet',
  'Dieses Gerät konnte keine Karten-App öffnen.',
];
const web = new Set(WEB.flatMap((file) => [...sourceWords(file)]));
const shared = sourceWords('packages/copy/src/clock-actions.ts');
const phone = germanSourceWords('apps/mobile/src/heute-messages.ts');
const isOwn = (words: string): boolean => PHONES_OWN.some((start) => words.startsWith(start));

test('every sentence of the phone’s „Heute“ is the web’s, or named as the phone’s own', () => {
  expect(phone.length).toBeGreaterThan(15);
  const unknown = phone.filter((words) => !isOwn(words) && !web.has(words) && !shared.has(words));
  expect(unknown).toEqual([]);
});

test('no sentence is named the phone’s own that the phone no longer says, or that the web says too', () => {
  expect(PHONES_OWN.filter((start) => !phone.some((words) => words.startsWith(start)))).toEqual([]);
  expect([...web].filter(isOwn)).toEqual([]);
});
