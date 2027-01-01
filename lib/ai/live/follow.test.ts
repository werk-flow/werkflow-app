import { expect, test } from 'bun:test';

import { KI_LIVE_PROTOCOL, type KiLiveEvent } from '@/lib/ai/live/events';
import {
  applyKiLiveEvents,
  fresherMessage,
  kiLiveCursor,
  kiLiveGapFillable,
  mergeNewer,
  mergeWindow,
  placeRow,
} from '@/lib/ai/live/follow';
import type { AiChatMessage, AiThreadWindow, AiToolRow } from '@/lib/ai/thread-types';

const command = 'c1';
const v = KI_LIVE_PROTOCOL;
const started: KiLiveEvent = {
  v,
  type: 'started',
  command,
  user: { sequence: 3, text: 'Wie entlüfte ich?' },
  answer: { sequence: 4 },
};
const text = (at: number, delta: string, saved = 0): KiLiveEvent => ({
  v,
  type: 'text',
  command,
  at,
  delta,
  saved,
});
const end = (length: number): KiLiveEvent => ({
  v,
  type: 'end',
  command,
  status: 'complete',
  failure: null,
  length,
});

const message = (
  key: string,
  sequence: number,
  patch: Partial<Extract<AiChatMessage, { role: 'user' | 'assistant' }>> = {},
): AiChatMessage => ({
  key,
  sequence,
  role: 'assistant',
  status: 'complete',
  text: '',
  failure: null,
  ...patch,
});
const earlier: AiThreadWindow = {
  hasOlder: false,
  messages: [
    message('c0:user', 1, { role: 'user', text: 'Hallo' }),
    message('c0:assistant', 2, { text: 'Hi' }),
  ],
};
/** One event through the page's apply step: `applied` when nothing of it waits for a read. */
function applyKiLiveEvent(
  window: AiThreadWindow,
  event: KiLiveEvent,
): { window: AiThreadWindow; applied: boolean } {
  const result = applyKiLiveEvents(window, [event]);
  return { window: result.window, applied: result.held.length === 0 };
}
const answerOf = (window: AiThreadWindow): AiChatMessage | undefined =>
  window.messages.find(
    (entry): entry is AiChatMessage => entry.key === `${command}:assistant` && entry.role === 'assistant',
  );

test('a started turn adds the message and an empty answer in sequence order, once', () => {
  const { window } = applyKiLiveEvent(earlier, started);
  expect(window.messages.map((entry) => [entry.key, entry.sequence, entry.status])).toEqual([
    ['c0:user', 1, 'complete'],
    ['c0:assistant', 2, 'complete'],
    ['c1:user', 3, 'complete'],
    ['c1:assistant', 4, 'streaming'],
  ]);
  expect(applyKiLiveEvent(window, started).window, 'a repeated start must change nothing').toBe(window);
});

test('text extends the answer at its offset; text the page holds changes nothing; an overlap adds only the rest', () => {
  let window = applyKiLiveEvent(earlier, started).window;
  window = applyKiLiveEvent(window, text(0, 'Erst ')).window;
  window = applyKiLiveEvent(window, text(5, 'das Ventil')).window;
  expect(answerOf(window)?.text).toBe('Erst das Ventil');
  expect(applyKiLiveEvent(window, text(5, 'das')).window, 'repeated text must not render again').toBe(window);
  window = applyKiLiveEvent(window, text(9, 'Ventil öffnen')).window;
  expect(answerOf(window)?.text).toBe('Erst das Ventil öffnen');
});

test('text past a gap is not applied, and a read from the cursor lets it apply', () => {
  const window = applyKiLiveEvent(earlier, started).window;
  const late = text(16, 'öffnen', 16);
  const gap = applyKiLiveEvent(window, late);
  expect(gap.applied, 'text past what the page holds must wait for a read').toBe(false);
  expect(gap.window).toBe(window);
  const snapshot: AiThreadWindow = {
    hasOlder: false,
    messages: [message(`${command}:assistant`, 4, { status: 'streaming', text: 'Erst das Ventil ' })],
  };
  const result = applyKiLiveEvents(mergeNewer(window, snapshot), [late]);
  expect(result.held).toEqual([]);
  expect(answerOf(result.window)?.text).toBe('Erst das Ventil öffnen');
});

test('an end applies only when the page holds the whole answer; otherwise the saved answer is read', () => {
  let window = applyKiLiveEvent(earlier, started).window;
  window = applyKiLiveEvent(window, text(0, 'Fertig.')).window;
  expect(applyKiLiveEvent(window, end(12)).applied, 'an end with text the page missed must be read').toBe(
    false,
  );
  const ended = applyKiLiveEvent(window, end(7)).window;
  expect(answerOf(ended)?.status).toBe('complete');
  expect(applyKiLiveEvent(ended, text(7, ' Noch was')).window, 'a finished answer takes no more text').toBe(
    ended,
  );
});

test('a stopped answer that kept less than the page holds is read, never cut on the page', () => {
  let window = applyKiLiveEvent(earlier, started).window;
  window = applyKiLiveEvent(window, text(0, 'Erst das Ventil öffnen')).window;
  const stopped = (length: number): KiLiveEvent => ({
    v,
    type: 'end',
    command,
    status: 'cancelled',
    failure: 'Du hast die Antwort angehalten.',
    length,
  });
  expect(applyKiLiveEvent(window, stopped(15)).applied, 'text past what the stop kept is read').toBe(false);
  const ended = applyKiLiveEvent(window, stopped(22)).window;
  expect(answerOf(ended)?.status).toBe('cancelled');
  expect(answerOf(ended)?.failure).toBe('Du hast die Antwort angehalten.');
});

test('a turn that starts past messages the page never saw waits for a read, so the cursor does not skip them', () => {
  const later: KiLiveEvent = {
    ...started,
    user: { sequence: 5, text: 'Noch was?' },
    answer: { sequence: 6 },
  };
  expect(applyKiLiveEvent(earlier, later).applied).toBe(false);
  expect(kiLiveCursor(earlier), 'the catch-up starts at the first message the page lacks').toBe(3);
});

test('a retried command whose answer lands past a missing sequence waits for a read', () => {
  const held: AiThreadWindow = { hasOlder: false, messages: [message('c1:user', 1, { role: 'user' })] };
  const retried: KiLiveEvent = {
    ...started,
    user: { sequence: 1, text: 'Wie entlüfte ich?' },
    answer: { sequence: 3 },
  };
  expect(applyKiLiveEvent(held, retried).applied).toBe(false);
  expect(applyKiLiveEvent(held, { ...retried, answer: { sequence: 2 } }).applied).toBe(true);
});

test('each started message shows its own saved time, and a copy read without one keeps the time held', () => {
  const savedAt = '2026-12-21T08:40:00.000Z';
  const retriedAt = '2026-12-21T08:45:00.000Z';
  // A retried command keeps its message's first save; only its answer is new.
  const retried: KiLiveEvent = {
    ...started,
    user: { sequence: 1, text: 'Wie entlüfte ich?', at: savedAt },
    answer: { sequence: 2, at: retriedAt },
  };
  const { window } = applyKiLiveEvent({ hasOlder: false, messages: [] }, retried);
  expect(window.messages.map((entry) => [entry.key, 'at' in entry ? entry.at : null])).toEqual([
    ['c1:user', savedAt],
    ['c1:assistant', retriedAt],
  ]);
  const held = message('c1:user', 1, { role: 'user', text: 'Wie entlüfte ich?', at: savedAt });
  const untimed = message('c1:user', 1, { role: 'user', text: 'Wie entlüfte ich?' });
  expect(fresherMessage(held, untimed), 'a copy without a time must keep the saved one').toEqual(held);
  const answered = message('c1:assistant', 2, { text: 'Erst das Ventil.' });
  expect(
    fresherMessage(message('c1:assistant', 2, { status: 'streaming', at: retriedAt }), answered),
  ).toEqual({
    ...answered,
    at: retriedAt,
  });
});

test('text for an answer the page never saw waits for a read', () => {
  expect(applyKiLiveEvent(earlier, text(0, 'Erst')).applied).toBe(false);
});

test('a read never takes back a finished answer or shortens one still being written', () => {
  const writing = message('a', 4, { status: 'streaming', text: 'Erst das Ventil' });
  const older = message('a', 4, { status: 'streaming', text: 'Erst das' });
  expect(fresherMessage(writing, older), 'an older snapshot must not shorten the answer').toBe(writing);
  const finished = message('a', 4, { text: 'Erst das Ventil öffnen.' });
  expect(fresherMessage(finished, writing), 'a snapshot must not reopen a finished answer').toBe(finished);
  expect(fresherMessage(writing, finished)).toBe(finished);
  expect(fresherMessage(writing, { ...writing }), 'an unchanged message keeps its object').toBe(writing);
});

test('the cursor starts at the first answer still being written, else after the last message', () => {
  expect(kiLiveCursor(null)).toBe(1);
  expect(kiLiveCursor(earlier)).toBe(3);
  expect(kiLiveCursor(applyKiLiveEvent(earlier, started).window)).toBe(4);
});

test('the cursor stops at the first sequence missing between held messages, even when a later turn settled', () => {
  const later: AiThreadWindow = {
    hasOlder: false,
    messages: [...earlier.messages, message('c5:user', 5, { role: 'user' }), message('c5:assistant', 6)],
  };
  expect(kiLiveCursor(later)).toBe(3);
});

test('a new turn that starts while an older answer still shows as written asks for one catch-up', () => {
  const stuck: AiThreadWindow = {
    hasOlder: false,
    messages: [message('c0:user', 1, { role: 'user' }), message('c0:assistant', 2, { status: 'streaming' })],
  };
  expect(applyKiLiveEvents(stuck, [started]).stale).toBe(true);
  expect(applyKiLiveEvents(earlier, [started]).stale).toBe(false);
});

test('a catch-up keeps every message the page holds and adds the newer ones', () => {
  const merged = mergeNewer(earlier, {
    hasOlder: false,
    messages: [message('c1:user', 3, { role: 'user' })],
  });
  expect(merged.messages.map((entry) => entry.key)).toEqual(['c0:user', 'c0:assistant', 'c1:user']);
  expect(mergeNewer(earlier, { hasOlder: false, messages: [] }).messages).toEqual(earlier.messages);
});

test('a catch-up shows a stopped answer as saved, even when the page holds more of it', () => {
  const key = `${command}:assistant`;
  const writing: AiThreadWindow = {
    hasOlder: false,
    messages: [message(key, 4, { status: 'streaming', text: 'Erst das Ventil öffnen' })],
  };
  const stopped = message(key, 4, {
    status: 'cancelled',
    text: 'Erst das Ventil',
    failure: 'Du hast die Antwort angehalten.',
  });
  expect(mergeNewer(writing, { hasOlder: false, messages: [stopped] }).messages).toEqual([stopped]);
});

test('a gap is read only once the partial save covers it, and an end is read at once', () => {
  expect(kiLiveGapFillable([])).toBe(false);
  expect(
    kiLiveGapFillable([text(40, 'x', 20), text(41, 'y', 30)]),
    'a save short of the gap cannot fill it',
  ).toBe(false);
  expect(kiLiveGapFillable([text(40, 'x', 20), text(41, 'y', 41)])).toBe(true);
  expect(kiLiveGapFillable([text(40, 'x', 20), end(42)])).toBe(true);
});

const toolRow = (key: string, sequence: number, revision: number): AiToolRow => ({
  key,
  sequence,
  role: 'tool',
  status: revision === 1 ? 'streaming' : 'complete',
  revision,
  label: 'Aufträge',
  control: 'read',
  outcome: revision === 1 ? null : 'ok',
  doing: null,
  summary: null,
  source: null,
  hasDetail: revision > 1,
  approval: null,
});

test('an older page stays when the window read starts right after a tool row it holds', () => {
  // The page shows sequences 1–3, the last a tool row; the latest window starts at 4.
  const shown: AiThreadWindow = {
    hasOlder: true,
    messages: [
      message('c1:user', 1, { role: 'user' }),
      message('c1:assistant', 2),
      toolRow('c1:tool:1', 3, 2),
    ],
  };
  const latest: AiThreadWindow = {
    hasOlder: true,
    messages: [message('c2:user', 4, { role: 'user' }), message('c2:assistant', 5)],
  };
  const merged = mergeWindow(shown, latest);
  expect(merged.messages.map((entry) => entry.sequence)).toEqual([1, 2, 3, 4, 5]);
  expect(merged.hasOlder, 'the older pages already shown keep their own paging state').toBe(true);
});

test('a live row lands at its place, and a later save of it replaces it while an older one never does', () => {
  const window: AiThreadWindow = {
    hasOlder: false,
    messages: [message('c1:user', 1, { role: 'user' }), message('c1:assistant', 2, { status: 'streaming' })],
  };
  const row = (revision: number): KiLiveEvent => ({
    v,
    type: 'row',
    command,
    row: toolRow('c1:tool:1', 3, revision),
  });
  const running = applyKiLiveEvents(window, [row(1)]);
  expect(running.held).toEqual([]);
  expect(running.window.messages.map((entry) => [entry.key, entry.status])).toEqual([
    ['c1:user', 'complete'],
    ['c1:assistant', 'streaming'],
    ['c1:tool:1', 'streaming'],
  ]);
  const done = applyKiLiveEvents(running.window, [row(2), row(1)]);
  expect(done.window.messages.at(-1)).toEqual(toolRow('c1:tool:1', 3, 2));
  expect(placeRow(done.window, toolRow('c1:tool:1', 3, 2)), 'an unchanged row keeps the window').toBe(
    done.window,
  );
});

test("an end carries the turn's rows, so a row whose send the page missed lands with it", () => {
  const window: AiThreadWindow = {
    hasOlder: false,
    messages: [
      message(`${command}:user`, 1, { role: 'user' }),
      message(`${command}:assistant`, 2, { status: 'streaming', text: 'Fertig.' }),
      toolRow(`${command}:tool:1`, 3, 1),
    ],
  };
  const ended: KiLiveEvent = {
    v,
    type: 'end',
    command,
    status: 'complete',
    failure: null,
    length: 7,
    rows: [toolRow(`${command}:tool:1`, 3, 2), toolRow(`${command}:tool:2`, 4, 2)],
  };
  const result = applyKiLiveEvents(window, [ended]);
  expect(result.held).toEqual([]);
  expect(result.window.messages.map((entry) => [entry.key, entry.status])).toEqual([
    [`${command}:user`, 'complete'],
    [`${command}:assistant`, 'complete'],
    [`${command}:tool:1`, 'complete'],
    [`${command}:tool:2`, 'complete'],
  ]);
});

test('an end that arrives after the page already ended the answer still places its rows', () => {
  const window: AiThreadWindow = {
    hasOlder: false,
    messages: [message(`${command}:assistant`, 2, { text: 'Fertig.' }), toolRow(`${command}:tool:1`, 3, 1)],
  };
  const ended: KiLiveEvent = {
    v,
    type: 'end',
    command,
    status: 'complete',
    failure: null,
    length: 7,
    rows: [toolRow(`${command}:tool:1`, 3, 2)],
  };
  expect(applyKiLiveEvents(window, [ended]).window.messages.at(-1)).toEqual(
    toolRow(`${command}:tool:1`, 3, 2),
  );
});

test('a row that reaches a tab without its turn waits for a read, so the cursor does not skip the turn', () => {
  // The tab missed `started`: it holds nothing of the turn whose row is at sequence 3.
  const empty: AiThreadWindow = { hasOlder: false, messages: [] };
  const row: KiLiveEvent = { v, type: 'row', command, row: toolRow(`${command}:tool:1`, 3, 1) };
  const result = applyKiLiveEvents(empty, [row]);
  expect(result.held, 'a row above sequences the page never loaded must wait').toEqual([row]);
  expect(kiLiveCursor(result.window), 'the catch-up starts at the first sequence the page lacks').toBe(1);
  expect(kiLiveGapFillable(result.held), 'a waiting row asks for a read').toBe(true);
  const read: AiThreadWindow = {
    hasOlder: false,
    messages: [
      message(`${command}:user`, 1, { role: 'user' }),
      message(`${command}:assistant`, 2, { status: 'streaming' }),
    ],
  };
  const filled = applyKiLiveEvents(mergeNewer(result.window, read), result.held);
  expect(filled.held).toEqual([]);
  expect(filled.window.messages.map((entry) => entry.sequence)).toEqual([1, 2, 3]);
});

test('an empty window read keeps its older pages when the page held nothing, and an empty thread has none', () => {
  expect(
    mergeWindow(null, { hasOlder: true, messages: [] }).hasOlder,
    'a read whose window holds no shown entry must still page older ones in',
  ).toBe(true);
  expect(mergeWindow(null, { hasOlder: false, messages: [] }).hasOlder).toBe(false);
});

test('a row of a stopped turn that arrives after the stop still lands, so a broken-off call shows as ended', () => {
  let window = applyKiLiveEvent(earlier, started).window;
  window = applyKiLiveEvent(window, text(0, 'Ich suche.')).window;
  const running = toolRow(`${command}:tool:1`, 5, 1);
  window = applyKiLiveEvents(window, [{ v, type: 'row', command, row: running }]).window;
  const stopped: KiLiveEvent = {
    v,
    type: 'end',
    command,
    status: 'cancelled',
    failure: 'Du hast die Antwort angehalten.',
    length: 10,
  };
  const broken = { ...running, status: 'failed' as const, revision: 2, outcome: 'failed' as const };
  const result = applyKiLiveEvents(window, [stopped, { v, type: 'row', command, row: broken }]);
  expect(result.held).toEqual([]);
  expect(answerOf(result.window)?.status).toBe('cancelled');
  expect(result.window.messages.find((entry) => entry.key === running.key)).toEqual(broken);
});

test('a card that waits is not final: the catch-up reads from it, so a decision another tab made lands', () => {
  const waiting: AiThreadWindow = {
    hasOlder: false,
    messages: [
      ...earlier.messages,
      {
        ...toolRow('c1:tool:1', 3, 2),
        control: 'confirm',
        approval: {
          id: 'a1',
          state: 'pending',
          expiresAt: '2099-01-01T00:00:00Z',
          title: 'Neue Anfrage',
          fields: [],
          result: null,
        },
      },
      message('c3:user', 4, { role: 'user' }),
      message('c3:assistant', 5),
    ],
  };
  expect(kiLiveCursor(waiting)).toBe(3);
});
