// check:changed scans apps/mobile/src/visit-{messages,states}.ts
// check:changed scans components/{auftraege,dokumente,inventar}/**/*.{ts,tsx}
import { expect, test } from 'bun:test';
import { BLOCKER_WORDS, EVIDENCE_STATUS_WORDS, EXECUTION_WORDS } from '../../apps/mobile/src/visit-messages';
import { EVIDENCE_FAMILIES, EXECUTION_FAMILIES, WORK_STATES } from '../../apps/mobile/src/visit-states';
import { statusPillColor } from '@/components/auftraege/status-classes';
import { JOB_PRIORITY_LABELS } from '@/lib/jobs/types';
import { WORK_ARTIFACT_STATUS_LABELS, WORK_ARTIFACT_STATUSES } from '@/lib/work-artifacts/types';
import {
  WORK_BLOCKER_REASON_LABELS,
  isTerminalWorkExecutionState,
  WORK_EXECUTION_LABELS,
  WORK_EXECUTION_STATES,
} from '@/lib/work-lifecycle/types';
import { germanSourceWords, sourceWords } from './source-words';

// The phone's Einsatz says the web's words for the same job. When one side changes, this fails: change the
// other side too, or name the phone's new sentence as its own.

const WEB = [
  'auftraege/artifacts/work-artifacts-section',
  'auftraege/instructions/job-instruction-item-row',
  'auftraege/instructions/job-instruction-items-card',
  'auftraege/lifecycle/work-lifecycle-blockers-section',
  'auftraege/work-pack/field-work-pack-overview',
  'auftraege/work-pack/field-work-pack-page',
  'auftraege/work-pack/field-work-pack-record-sources',
  'auftraege/work-pack/field-work-pack-source',
  'auftraege/work-pack/field-work-pack-time-section',
  'auftraege/work-pack/offline-today',
  'auftraege/work-pack/job-files-section',
  'dokumente/contextual-documents-empty-state',
  'inventar/job-materials-header',
  'inventar/job-materials-section',
  'inventar/material-movement-pill',
].map((name) => `components/${name}.tsx`);

/** The phone's own sentences: the start of each, up to where it is unmistakable. */
const PHONES_OWN = [
  'Diese Liste ist gekürzt.',
  'Einsatz öffnen',
  'Weitere Auftragsangaben',
  'Dokumente kannst du nur mit Netz öffnen.',
  'Das Dokument konnte nicht geöffnet werden.',
  'Dieses Dokument gibt es hier nicht mehr.',
  'Dieser Auftrag ist auf diesem Gerät nicht für offline gespeichert.',
  'Mehr zu diesem Auftrag ist noch nicht auf deinem Gerät.',
  'Dieser Auftrag gehört nicht mehr zu deinen Einsätzen.',
  'Frag im Büro nach, wenn du ihn noch brauchst.',
];

/** Words the web writes around a value or with a colon, and how they stand there. */
const WRITTEN_APART: Record<string, string> = {
  [`Priorität ${JOB_PRIORITY_LABELS.hoch}`]: 'Priorität',
  'Wiedervorlage:': '· Wiedervorlage:',
  'Nummer im Altsystem': 'Nummer im Altsystem:',
  Projekt: 'Projekt:',
  Erledigt: 'erledigt',
  Offen: 'offen',
  'Halte Bericht, Aufmaß oder Mangel über „Arbeitsnachweis erstellen“ fest.':
    'Halte Bericht, Aufmaß oder Mangel über „Neu“ fest.',
};

const LISTS = [
  [EXECUTION_WORDS, WORK_EXECUTION_LABELS],
  [BLOCKER_WORDS, WORK_BLOCKER_REASON_LABELS],
  [EVIDENCE_STATUS_WORDS, WORK_ARTIFACT_STATUS_LABELS],
] as const;

const web = new Set(WEB.flatMap((file) => [...sourceWords(file)]));
const isOwn = (words: string): boolean => PHONES_OWN.some((start) => words.startsWith(start));

test('each state and reason has the web’s word', () => {
  for (const [phone, webs] of LISTS) expect<Record<string, string>>(phone).toEqual(webs);
});

/** The phone's pill calls the family by what it shows. */
const glyphOf = (family: string): string => (family === 'working' ? 'running' : family);

test('each state is in the web’s family, which gives it its colour and symbol', () => {
  for (const state of WORK_EXECUTION_STATES)
    expect(statusPillColor('work', state)).toContain(`glyph-${glyphOf(EXECUTION_FAMILIES[state])} `);
  for (const status of WORK_ARTIFACT_STATUSES)
    expect(statusPillColor('artifact', status)).toContain(`glyph-${EVIDENCE_FAMILIES[status]} `);
});

test('the clock and a new Arbeitsnachweis stand on an Einsatz in the states the web’s work pack is not read-only in', () => {
  expect(WORK_STATES).toEqual(WORK_EXECUTION_STATES.filter((state) => !isTerminalWorkExecutionState(state)));
});

test('every other sentence of the phone’s Einsatz is the web’s, or named as the phone’s own', () => {
  const inLists = new Set(LISTS.flatMap(([phone]) => Object.values<string>(phone)));
  const phone = germanSourceWords('apps/mobile/src/visit-messages.ts');
  expect(phone.length).toBeGreaterThan(50);
  const unknown = phone.filter(
    (words) => !isOwn(words) && !inLists.has(words) && !web.has(WRITTEN_APART[words] ?? words),
  );
  expect(unknown).toEqual([]);
  expect(PHONES_OWN.filter((start) => !phone.some((words) => words.startsWith(start)))).toEqual([]);
  expect([...web].filter(isOwn)).toEqual([]);
});
