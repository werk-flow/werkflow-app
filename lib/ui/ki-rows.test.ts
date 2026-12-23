import { expect, test } from 'bun:test';

import type {
  AiApprovalCard,
  AiChatMessage,
  AiQuestionRow,
  AiThreadEntry,
  AiToolRow,
} from '@/lib/ai/thread-types';
import { rowFromItem } from '@/lib/ai/thread-rows';
import { singleToolLine, toolLabel } from '@/lib/ai/tools/tool-lines';
import { AI_TURN_FAILURE_MESSAGES } from '@/lib/ai/turn-messages';
import {
  afterSaved,
  answerAgainQuestion,
  approvalShownState,
  failureExplanation,
  finalWholeAnswer,
  questionAnswer,
  resendableQuestion,
  rowRunning,
  runningStep,
  threadListState,
  timelineEntries,
  toolDetailLines,
  waitingApprovals,
} from '@/lib/ui/ki-rows';
import { timelineRange } from '@/lib/ui/ki-timeline-range';

type TextMessage = Extract<AiChatMessage, { role: 'user' | 'assistant' }>;

const message = (key: string, sequence: number, patch: Partial<TextMessage> = {}): TextMessage => ({
  key,
  sequence,
  role: key.endsWith(':user') ? 'user' : 'assistant',
  status: 'complete',
  text: '',
  failure: null,
  ...patch,
});
const tool = (key: string, sequence: number, patch: Partial<AiToolRow> = {}): AiToolRow => ({
  key,
  sequence,
  role: 'tool',
  status: 'complete',
  revision: 2,
  label: 'Kunden und Einsatzorte',
  control: 'read',
  outcome: 'ok',
  doing: null,
  summary: null,
  source: null,
  hasDetail: true,
  approval: null,
  ...patch,
});
const question = (key: string, sequence: number): AiQuestionRow => ({
  key,
  sequence,
  role: 'question',
  status: 'complete',
  revision: 1,
  question: 'Welchen Kunden meinst du?',
  options: ['Müller Haustechnik', 'Müller Bau'],
});

test('old stored reads show their results first without changing the saved summary', () => {
  const stored = (label: string, summary: string) => {
    const row = rowFromItem({
      kind: 'tool_call',
      idempotency_key: 'a:tool:1',
      status: 'complete',
      sequence: 3,
      body: { revision: 2, control: 'read', outcome: 'ok', label, summary },
    });
    if (row?.role !== 'tool') throw new Error('Missing stored read');
    expect(row.summary).toBe(summary);
    return row;
  };
  const job = stored('Auftrag lesen', 'A-12 · Küche · Abfluss');
  expect(toolLabel(job)).toBe('Auftrag');
  expect(singleToolLine(job)).toBe('Auftrag A-12 gelesen · Küche · Abfluss');
  expect(singleToolLine(stored('Kunden und Einsatzorte finden', '1 Kunde gefunden'))).toBe(
    '1 Kunde gefunden',
  );
  expect(singleToolLine(stored('Anfrage lesen', 'Nicht gefunden'))).toBe('Anfrage nicht gefunden');
  expect(singleToolLine(tool('a', 1, { outcome: 'failed' }))).toBe('Kunden und Einsatzorte');
});

test("a turn's tool rows stand above its answer, and its question below it", () => {
  const entries: AiThreadEntry[] = [
    message('c1:user', 1),
    message('c1:assistant', 2),
    tool('c1:tool:1', 3),
    question('c1:tool:2', 4),
    message('c2:user', 5),
  ];
  expect(timelineEntries(entries).map((entry) => entry.key)).toEqual([
    'c1:user',
    'c1:tool:1',
    'c1:assistant',
    'c1:tool:2',
    'c2:user',
  ]);
});

test('a question waits for an answer once its turn ended, until a message follows it, and then shows that message', () => {
  const asked = question('c1:tool:1', 3);
  const thread: AiThreadEntry[] = [message('c1:user', 1), message('c1:assistant', 2), asked];
  expect(
    questionAnswer(
      [message('c1:user', 1), message('c1:assistant', 2, { status: 'streaming' }), asked],
      asked,
    ),
  ).toBe('closed');
  expect(questionAnswer(thread, asked)).toBe('open');
  const reply = message('c2:user', 4, { text: 'Müller Bau' });
  expect(questionAnswer([...thread, reply, message('c2:assistant', 5)], asked)).toEqual({
    answered: 'Müller Bau',
  });
  // A reply refused before its turn started leaves the question open, so a tap sends it again.
  expect(questionAnswer([...thread, reply], asked)).toBe('open');
  // A later reply that got its turn answers it, past a refused one.
  const later = message('c3:user', 5, { text: 'Müller Haustechnik' });
  expect(questionAnswer([...thread, reply, later, message('c3:assistant', 6)], asked)).toEqual({
    answered: 'Müller Haustechnik',
  });
  // Two questions of one turn: a reply answers only the latest one before it.
  const second = question('c1:tool:2', 4);
  const both = [...thread, second, message('c2:user', 5, { text: 'Müller Bau' }), message('c2:assistant', 6)];
  expect(questionAnswer(both, asked)).toBe('closed');
  expect(questionAnswer(both, second)).toEqual({ answered: 'Müller Bau' });
  // A question whose asking answer is on an older page has ended its turn.
  expect(questionAnswer([asked], asked)).toBe('open');
  expect(questionAnswer([...thread, question('c1:tool:2', 4)], asked)).toBe('closed');
});

test('a tool row left running by a turn that ended shows as broken off', () => {
  const running = tool('c1:tool:1', 3, { status: 'streaming', revision: 1, outcome: null });
  const answer = message('c1:assistant', 2, { status: 'streaming' });
  expect(rowRunning([answer, running], running)).toBe(true);
  expect(rowRunning([{ ...answer, status: 'failed' }, running], running)).toBe('stopped');
  expect(rowRunning([answer], tool('c1:tool:2', 4))).toBe(false);
});

test('an opened tool row lists its input and records without ids, and links only into the app', () => {
  const lines = toolDetailLines({
    input: { suche: 'Müller' },
    result: {
      kunden: [
        {
          kundeId: '34000000-0000-4000-8000-000000000001',
          name: { source: 'record_text', text: 'Müller Haustechnik' },
          kundennummer: { source: 'record_text', text: 'K-1001' },
          einsatzorte: [{ name: { source: 'record_text', text: 'Heizraum' }, adresse: null }],
          link: '/kunden/34000000-0000-4000-8000-000000000001',
        },
        { name: { source: 'record_text', text: 'Fremd' }, link: 'https://evil.example/k?d=geheim' },
      ],
      gesamt: 12,
    },
  });
  expect(lines).toEqual({
    input: ['suche: Müller'],
    entries: [
      {
        text: 'Müller Haustechnik · K-1001',
        details: ['Heizraum'],
        href: '/kunden/34000000-0000-4000-8000-000000000001',
      },
      { text: 'Fremd', details: [], href: null },
    ],
    total: 12,
  });
});

test('an opened article row names each of its numbers', () => {
  const lines = toolDetailLines({
    result: {
      artikel: [
        {
          name: { source: 'record_text', text: 'Dichtung' },
          bestand: 12,
          verfuegbar: 8,
          lieferanten: [{ artikelnummer: { source: 'record_text', text: 'GC-1' }, packungsmenge: 10 }],
        },
      ],
      gesamt: 1,
    },
  });
  expect(lines.entries).toEqual([
    { text: 'Dichtung · Bestand: 12 · verfügbar: 8', details: ['GC-1 · Packungsmenge: 10'], href: null },
  ]);
});

test('a question shows its first reply by sequence, whatever order the page holds the turns in', () => {
  const asked = question('c1:tool:1', 3);
  // A later turn of another tab landed before this tab's own turn settled.
  const entries: AiThreadEntry[] = [
    message('c1:user', 1),
    message('c1:assistant', 2),
    asked,
    message('c3:user', 6, { text: 'Müller Haustechnik' }),
    message('c3:assistant', 7),
    message('c2:user', 4, { text: 'Müller Bau' }),
    message('c2:assistant', 5),
  ];
  expect(questionAnswer(entries, asked), 'the reply right after the question answers it').toEqual({
    answered: 'Müller Bau',
  });
});

const NOW = Date.parse('2026-12-02T12:00:00Z');
const card = (state: AiApprovalCard['state'], expiresAt = '2026-12-03T12:00:00Z'): AiApprovalCard => ({
  id: `approval-${state}`,
  state,
  expiresAt,
  title: 'Neue Anfrage: Heizung fällt aus',
  fields: [{ label: 'Kurzbeschreibung', value: 'Heizung fällt aus' }],
  result: null,
});
const change = (key: string, sequence: number, approval: AiApprovalCard): AiToolRow =>
  tool(key, sequence, { control: 'confirm', hasDetail: false, approval });

test('a change left pending past its expiry shows as expired; a decided one keeps its state', () => {
  expect(approvalShownState(card('pending'), NOW)).toBe('pending');
  expect(approvalShownState(card('pending', '2026-12-02T12:00:00Z'), NOW)).toBe('expired');
  expect(approvalShownState(card('denied', '2026-12-01T00:00:00Z'), NOW)).toBe('denied');
});

test("only the latest settled turn's waiting changes share the card, and an expired or decided one never waits", () => {
  const older = change('c1:tool:1', 3, card('pending'));
  const first = change('c2:tool:1', 7, card('pending'));
  const second = change('c2:tool:2', 8, card('pending'));
  const decided = change('c2:tool:3', 9, card('executed'));
  expect(waitingApprovals([older, first, second, decided, tool('c2:tool:4', 10)], NOW)).toEqual({
    turn: 'c2',
    rows: [first, second],
  });
  expect(
    waitingApprovals([older, change('c2:tool:1', 7, card('pending', '2026-12-02T11:00:00Z'))], NOW),
  ).toEqual({ turn: 'c1', rows: [older] });
  expect(waitingApprovals([decided], NOW)).toBeNull();
  // A turn still written may add changes: its card waits until the answer ends.
  const writing = message('c2:assistant', 11, { status: 'streaming' });
  expect(waitingApprovals([older, first, second, writing], NOW)).toEqual({ turn: 'c1', rows: [older] });
});

test("a turn's proposed changes stand on one card below its answer, its other tool rows above it", () => {
  const read = tool('c1:tool:1', 2);
  const first = change('c1:tool:2', 3, card('pending'));
  const second = change('c1:tool:3', 4, card('pending'));
  const entries: AiThreadEntry[] = [
    message('c1:user', 1),
    read,
    first,
    second,
    message('c1:assistant', 5),
    message('c2:user', 6),
  ];
  expect(timelineEntries(entries)).toEqual([
    message('c1:user', 1),
    read,
    message('c1:assistant', 5),
    { role: 'card', key: 'c1:card', sequence: 3, turn: 'c1', rows: [first, second] },
    message('c2:user', 6),
  ]);
});

test("a read thread's list row shows its newest message with words, and waits only while its rows hold a waiting change", () => {
  const asked = message('c1:user', 1, { text: 'Wie entlüfte ich den Heizkörper?' });
  const answered = message('c1:assistant', 2, { text: 'Öffne das **Entlüftungsventil**.' });
  const empty = message('c2:assistant', 5, { status: 'failed', text: '' });
  // Rows come in any order; the newest by sequence wins.
  expect(threadListState([answered, empty, asked], [], NOW)).toEqual({
    preview: 'Öffne das Entlüftungsventil.',
    waiting: [],
  });
  const pending = change('c1:tool:1', 3, card('pending'));
  expect(threadListState([asked, answered, pending], [], NOW).waiting).toEqual([
    { key: 'c1:tool:1', expiresAt: '2026-12-03T12:00:00Z' },
  ]);
  expect(threadListState([tool('c1:tool:2', 4)], [], NOW)).toEqual({ preview: null, waiting: [] });
});

test('the rows judge only the waiting changes they hold; one the list found beyond them waits until it expires', () => {
  const decided = change('c1:tool:1', 3, card('executed'));
  const listed = (key: string, expiresAt = '2026-12-03T12:00:00Z') => [{ key, expiresAt }];
  // The list read found c1:tool:1 waiting; the rows show it decided since.
  expect(threadListState([decided], listed('c1:tool:1'), NOW).waiting).toEqual([]);
  // A change older than the rows reach is not in them: it still waits, also without rows.
  expect(threadListState([decided], listed('c0:tool:1'), NOW).waiting).toEqual(listed('c0:tool:1'));
  expect(threadListState([], listed('c0:tool:1'), NOW).waiting).toEqual(listed('c0:tool:1'));
  // Once it expires, it waits no more.
  expect(threadListState([], listed('c0:tool:1', '2026-12-02T12:00:00Z'), NOW).waiting).toEqual([]);
});

const INTERRUPTED = AI_TURN_FAILURE_MESSAGES.interrupted;

test('only a failure a second try may get past, of a turn that made nothing, offers to send its question again', () => {
  const question = message('a:user', 1, { text: 'Wann kommt Murat?' });
  const failed = (failure: string) => [question, message('a:assistant', 4, { status: 'failed', failure })];
  for (const failure of ['undecidable', 'timeout', 'provider_unavailable', 'interrupted'] as const)
    expect(resendableQuestion(failed(AI_TURN_FAILURE_MESSAGES[failure]), false)?.text).toBe(question.text);
  for (const failure of [
    'step_limit',
    'disabled',
    'input_too_large',
    'answer_too_long',
    'model_refused',
  ] as const)
    expect(resendableQuestion(failed(AI_TURN_FAILURE_MESSAGES[failure]), false)).toBeNull();
  // A draft or a change that ran would be made twice.
  const draft = tool('a:tool:2', 2, { control: 'draft' });
  expect(resendableQuestion([...failed(INTERRUPTED), draft], false)).toBeNull();
  expect(resendableQuestion([...failed(INTERRUPTED), { ...draft, outcome: 'failed' }], false)?.text).toBe(
    question.text,
  );
});

test("„Neu antworten“ asks a whole final answer's question again only while nothing runs and the turn made nothing", () => {
  const question = message('a:user', 1, { text: 'Was ist bei Familie Berger offen?' });
  const whole = message('a:assistant', 3);
  expect(answerAgainQuestion([question, whole], false)).toEqual({ key: 'a:assistant', text: question.text });
  // A failed answer offers „Erneut senden“ instead, a running one nothing yet.
  expect(
    answerAgainQuestion(
      [question, message('a:assistant', 3, { status: 'failed', failure: INTERRUPTED })],
      false,
    ),
  ).toBeNull();
  expect(
    answerAgainQuestion([question, message('a:assistant', 3, { status: 'streaming' })], false),
  ).toBeNull();
  // Only the final turn's answer: a later question took its place.
  expect(answerAgainQuestion([question, whole, message('b:user', 4)], false)).toBeNull();
  // A draft would be made twice; a waiting Vorschlag is declined by the new message, so it still offers.
  expect(answerAgainQuestion([question, tool('a:tool:2', 2, { control: 'draft' }), whole], false)).toBeNull();
  expect(answerAgainQuestion([question, whole, change('a:tool:4', 4, card('pending'))], false)?.text).toBe(
    question.text,
  );
});

test("„Kopieren“ copies only the final turn's whole answer, and none while an answer runs", () => {
  const asked = message('a:user', 1, { text: 'Was ist offen?' });
  const whole = message('a:assistant', 2, { text: 'Zwei Aufträge.' });
  expect(finalWholeAnswer([asked, whole, change('a:tool:3', 3, card('pending'))])).toEqual({
    key: 'a:assistant',
    text: 'Zwei Aufträge.',
  });
  expect(finalWholeAnswer([asked, message('a:assistant', 2, { text: ' ' })])).toBeNull();
  expect(finalWholeAnswer([asked, whole, message('b:user', 3)])).toBeNull();
  expect(finalWholeAnswer([asked, whole, message('b:assistant', 4, { status: 'streaming' })])).toBeNull();
});

test('a turn made something once a draft was made, a change ran or WerkFlow KI wrote a file', () => {
  const confirm = (state: AiApprovalCard['state']) => change('a:tool:2', 2, card(state));
  const made = (entries: AiThreadEntry[]) =>
    failureExplanation(entries, { key: 'a:assistant', failure: INTERRUPTED }).endsWith('siehst du oben.');
  expect(made([tool('a:tool:2', 2)])).toBe(false);
  expect(made([tool('a:tool:2', 2, { control: 'draft' })])).toBe(true);
  expect(made([tool('b:tool:2', 2, { control: 'draft' })])).toBe(false);
  expect(made([confirm('pending')])).toBe(false);
  expect(made([confirm('executed')])).toBe(true);
});

test('a failed answer says whether its question is kept and whether something was made', () => {
  const answer = { key: 'a:assistant', failure: INTERRUPTED };
  expect(failureExplanation([], answer)).toBe(
    `${INTERRUPTED} Deine Frage ist gespeichert, und es wurde nichts angelegt.`,
  );
  expect(failureExplanation([change('a:tool:2', 2, card('executed'))], answer)).toBe(
    `${INTERRUPTED} Deine Frage ist gespeichert. Was schon angelegt wurde, siehst du oben.`,
  );
});

test("a running answer names its turn's running tool", () => {
  const done = tool('a:tool:1', 1, { label: 'Aufträge' });
  const entries = [
    done,
    tool('a:tool:2', 2, { status: 'streaming', label: 'Murats Montag prüfen' }),
    tool('b:tool:3', 3, { status: 'streaming', label: 'Anderer Chat' }),
  ];
  expect(runningStep(entries, 'a:assistant')).toBe('Murats Montag prüfen');
  expect(runningStep(entries.slice(0, 1), 'a:assistant')).toBeNull();
  const plan: AiThreadEntry = {
    key: 'a:todo:4',
    sequence: 4,
    role: 'todo',
    status: 'complete',
    revision: 1,
    steps: [
      { text: 'Termine lesen', done: true },
      { text: 'Material prüfen', done: false },
    ],
  };
  expect(runningStep([done, plan], 'a:assistant')).toBe('Material prüfen');
});

test('a running tool says what it does when its tool names it', () => {
  const entries: AiThreadEntry[] = [
    message('c1:user', 1),
    message('c1:assistant', 2, { status: 'streaming' }),
    tool('c1:tool:1', 3, { status: 'streaming', doing: 'Liest den Auftrag' }),
  ];
  expect(runningStep(entries, 'c1:assistant')).toBe('Liest den Auftrag');
});

test('a running answer names its running tool on its own line, so the tool shows as its row only once done', () => {
  const entries: AiThreadEntry[] = [
    message('c1:user', 1),
    message('c1:assistant', 2, { status: 'streaming' }),
    tool('c1:tool:1', 3),
    tool('c1:tool:2', 4, { status: 'streaming', doing: 'Liest den Auftrag' }),
  ];
  expect(timelineEntries(entries).map((entry) => entry.key)).toEqual([
    'c1:user',
    'c1:tool:1',
    'c1:assistant',
  ]);
  // An answer that ended leaves its running tool on screen, here with the first read on their card of checks.
  const ended = entries.map((entry) => (entry.key === 'c1:assistant' ? message('c1:assistant', 2) : entry));
  const checks = timelineEntries(ended).find((entry) => entry.role === 'checks');
  expect(checks?.role === 'checks' ? checks.rows.map((row) => row.key) : []).toEqual([
    'c1:tool:1',
    'c1:tool:2',
  ]);
});

test("two or more reads of a turn share one card of checks, and the turn's sources follow it once each", () => {
  const job = { label: 'Auftrag A-1', href: '/auftraege/A-1' };
  const offer = { label: 'Angebot ANG-1', href: '/angebote/1' };
  const entries: AiThreadEntry[] = [
    message('c1:user', 1),
    message('c1:assistant', 2),
    tool('c1:tool:1', 3, { source: job }),
    tool('c1:tool:2', 4, { control: 'draft' }),
    tool('c1:tool:3', 5, { source: offer }),
    tool('c1:tool:4', 6, { source: job }),
    message('c2:user', 7),
    message('c2:assistant', 8),
    tool('c2:tool:1', 9),
  ];
  const shown = timelineEntries(entries);
  expect(shown.map((entry) => entry.key)).toEqual([
    'c1:user',
    'c1:checks',
    'c1:tool:2',
    'c1:assistant',
    'c1:sources',
    'c2:user',
    'c2:tool:1',
    'c2:assistant',
  ]);
  const checks = shown.find((entry) => entry.role === 'checks');
  expect(checks?.role === 'checks' ? checks.rows.map((row) => row.key) : null).toEqual([
    'c1:tool:1',
    'c1:tool:3',
    'c1:tool:4',
  ]);
  const sources = shown.find((entry) => entry.role === 'sources');
  expect(sources?.role === 'sources' ? sources.sources : null, 'each page once, in read order').toEqual([
    job,
    offer,
  ]);
});

test('a late settlement from another tab cannot change which failed question is the latest', () => {
  const first = message('a:user', 1, { text: 'Erste Frage' });
  const second = message('b:user', 3, { text: 'Zweite Frage' });
  const failure = { status: 'failed', failure: INTERRUPTED } as const;
  const earlier = [first, message('a:assistant', 2)];
  const latest = [second, message('b:assistant', 4, failure)];
  expect(resendableQuestion([...latest, ...earlier], true)).toEqual({
    key: 'b:assistant',
    text: second.text,
  });
  expect(
    resendableQuestion([second, message('b:assistant', 4), first, message('a:assistant', 2, failure)], false),
  ).toBeNull();
  expect(resendableQuestion([...latest].reverse(), true)).toBeNull();
});

test('a failed question must be complete, text-only and from the latest turn', () => {
  const question = message('a:user', 2, { text: 'Wo?' });
  const failure = message('a:assistant', 3, { status: 'failed', failure: INTERRUPTED });
  const turn = [question, failure];
  expect(resendableQuestion(turn, false)).toEqual({ key: failure.key, text: question.text });
  expect(resendableQuestion(turn, true)).toBeNull();
  expect(resendableQuestion([failure], false)).toBeNull();
  expect(resendableQuestion([...turn, message('b:user', 4)], false)).toBeNull();
  // A stopped answer was the person's choice; one that took too long may get through a second time.
  const ended = (text: string) => message('a:assistant', 3, { status: 'cancelled', failure: text });
  expect(resendableQuestion([question, ended(AI_TURN_FAILURE_MESSAGES.stopped)], false)).toBeNull();
  expect(resendableQuestion([question, ended(AI_TURN_FAILURE_MESSAGES.timeout)], false)?.text).toBe(
    question.text,
  );
  expect(resendableQuestion([message('x:assistant', 1, { status: 'streaming' }), ...turn], false)).toBeNull();
  expect(
    resendableQuestion(
      [
        {
          key: 'a:file:1',
          sequence: 1,
          role: 'file',
          status: 'complete',
          text: '',
          failure: null,
          file: {
            fileId: '1',
            name: 'Plan.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 4,
            pages: 1,
            origin: 'upload',
          },
        },
        ...turn,
      ],
      false,
    ),
  ).toBeNull();
});

test("a sent turn stands after a long chat's history before the server gives it its sequences", () => {
  const history = Array.from({ length: 20 }, (_, turn) => [
    message(`old${turn}:user`, 2 * turn + 1),
    message(`old${turn}:assistant`, 2 * turn + 2),
  ]).flat();
  const sent = [message('new:user', 0), message('new:assistant', 0, { status: 'streaming' })];
  const keys = timelineEntries([...history, ...afterSaved(history, sent)]).map((entry) => entry.key);
  expect(keys.slice(-2)).toEqual(['new:user', 'new:assistant']);
  // The timeline renders its latest rows first, so the running answer and its Stopp are among them.
  const { start, end } = timelineRange(keys, new Map(), null);
  expect(keys.slice(start, end)).toContain('new:assistant');
});

test('a draft call without its result may have saved its draft, so its question is not sent again', () => {
  const turn = [
    message('a:user', 1, { text: 'Leg ein Angebot an' }),
    tool('a:tool:2', 2, { control: 'draft', status: 'streaming', outcome: null }),
    message('a:assistant', 3, { status: 'failed', failure: INTERRUPTED }),
  ];
  expect(resendableQuestion(turn, false)).toBeNull();
  expect(failureExplanation(turn, { key: 'a:assistant', failure: INTERRUPTED })).toBe(
    `${INTERRUPTED} Deine Frage ist gespeichert. Was schon angelegt wurde, siehst du oben.`,
  );
});
