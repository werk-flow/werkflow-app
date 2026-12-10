import { expect, test } from 'bun:test';
import { createLiveReads, type LiveReads } from './live-reads';

type HeldRead = {
  readKey: string;
  signal: AbortSignal;
  isCurrent: () => boolean;
  answer: (value: string) => Promise<void>;
};

/** A live view whose reads wait until the test answers them, recording what each step did. */
function heldLiveReads(): {
  reads: LiveReads;
  started: HeldRead[];
  committed: string[];
  failed: unknown[];
  reading: boolean[];
  setReadKey: (key: string) => void;
  suspend: (on: boolean) => void;
} {
  const started: HeldRead[] = [];
  const committed: string[] = [];
  const failed: unknown[] = [];
  const reading: boolean[] = [];
  let readKey = 'inputs-a';
  let suspended = false;
  const reads = createLiveReads<string>({
    read: (signal, isCurrent) =>
      new Promise<string>((resolve) => {
        started.push({
          readKey,
          signal,
          isCurrent,
          answer: async (value) => {
            resolve(value);
            // Drain the queued continuations: the read's commit and a follow-up it starts.
            await new Promise<void>((drained) => setImmediate(drained));
          },
        });
      }),
    readKey: () => readKey,
    reading: (on) => reading.push(on),
    commit: (result) => committed.push(result),
    fail: (error) => failed.push(error),
    holdFollowUp: () => suspended,
  });
  return {
    reads,
    started,
    committed,
    failed,
    reading,
    setReadKey: (key) => (readKey = key),
    suspend: (on) => (suspended = on),
  };
}

function readAt(started: HeldRead[], index: number): HeldRead {
  const read = started[index];
  if (!read) throw new Error(`Read ${index + 1} never started.`);
  return read;
}

test('a request for the same inputs during a read waits for it and runs one follow-up; the first is not aborted', async () => {
  const view = heldLiveReads();
  void view.reads.request('refresh');
  const echo = view.reads.request('event');

  expect(view.started, 'A same-input request must not start a second concurrent read.').toHaveLength(1);
  expect(readAt(view.started, 0).signal.aborted, 'The read in flight must finish its work.').toBe(false);

  await readAt(view.started, 0).answer('after save');
  expect(view.committed, 'An event request lets the read in flight commit.').toEqual(['after save']);
  expect(view.started, 'Exactly one follow-up starts once the read settles.').toHaveLength(2);

  await readAt(view.started, 1).answer('after echo');
  await echo;
  expect(view.committed).toEqual(['after save', 'after echo']);
  expect(view.reading, 'The view stays reading from the first read until the follow-up settles.').toEqual([
    true,
    true,
    false,
  ]);
});

test('several requests during a read coalesce into one follow-up', async () => {
  const view = heldLiveReads();
  void view.reads.request('refresh');
  const waiting = [view.reads.request('event'), view.reads.request('refresh'), view.reads.request('event')];

  await readAt(view.started, 0).answer('first');
  expect(view.started, 'Three requests during the read must start exactly one follow-up.').toHaveLength(2);
  await readAt(view.started, 1).answer('follow-up');
  await Promise.all(waiting);

  expect(view.started).toHaveLength(2);
  expect(view.reading.at(-1)).toBe(false);
});

test('a refresh during a read drops its result: a read that may predate the save never shows', async () => {
  const view = heldLiveReads();
  void view.reads.request('event');
  const refreshed = view.reads.request('refresh');

  await readAt(view.started, 0).answer('before save');
  expect(view.committed, 'The read in flight when the refresh came must not commit.').toEqual([]);

  await readAt(view.started, 1).answer('after save');
  await refreshed;
  expect(view.committed).toEqual(['after save']);
});

test('a request for other inputs aborts the read in flight and reads at once', async () => {
  const view = heldLiveReads();
  void view.reads.request('refresh');
  view.setReadKey('inputs-b');
  void view.reads.request('refresh');

  expect(readAt(view.started, 0).signal.aborted, 'A read for old inputs must be aborted.').toBe(true);
  expect(view.started, 'The read for the new inputs starts without waiting.').toHaveLength(2);
  expect(readAt(view.started, 1).readKey).toBe('inputs-b');
});

test('an older result never replaces a newer one, even when its reader ignores the abort', async () => {
  const view = heldLiveReads();
  void view.reads.request('refresh');
  view.setReadKey('inputs-b');
  void view.reads.request('refresh');

  await readAt(view.started, 1).answer('newer');
  await readAt(view.started, 0).answer('older');

  expect(view.committed, 'The aborted read for the old inputs must never commit.').toEqual(['newer']);
  expect(view.started, 'A late older result must not start a follow-up.').toHaveLength(2);
  expect(view.reading.at(-1)).toBe(false);
});

test('a result for inputs that changed while it ran never commits', async () => {
  const view = heldLiveReads();
  void view.reads.request('refresh');
  view.setReadKey('inputs-b');

  await readAt(view.started, 0).answer('old inputs');

  expect(view.committed).toEqual([]);
});

test('a requester waiting for a follow-up of a changed input is answered by the new read', async () => {
  const view = heldLiveReads();
  void view.reads.request('refresh');
  let answered = false;
  void view.reads.request('event').then(() => (answered = true));
  view.setReadKey('inputs-b');
  void view.reads.request('refresh');

  await readAt(view.started, 0).answer('old inputs');
  expect(answered, 'The aborted read must not answer a request made for newer data.').toBe(false);
  await readAt(view.started, 1).answer('new inputs');
  expect(answered).toBe(true);
  expect(view.started, 'The aborted read hands its follow-up to the new read.').toHaveLength(2);
});

test('a discard aborts the read, drops its follow-up and answers its requesters', async () => {
  const view = heldLiveReads();
  void view.reads.request('refresh');
  const waiting = view.reads.request('event');

  view.reads.discard();
  await waiting;
  await readAt(view.started, 0).answer('discarded');

  expect(readAt(view.started, 0).signal.aborted).toBe(true);
  expect(view.committed).toEqual([]);
  expect(view.started, 'A discarded read starts no follow-up.').toHaveLength(1);
  expect(view.reading).toEqual([true, false]);
});

test('a thrown read reports its failure only while it is current', async () => {
  const failures: unknown[] = [];
  let fail: (error: Error) => void = () => undefined;
  const reads = createLiveReads<string>({
    read: () => new Promise<string>((_resolve, reject) => (fail = reject)),
    readKey: () => 'inputs-a',
    reading: () => undefined,
    commit: () => undefined,
    fail: (error) => failures.push(error),
    holdFollowUp: () => false,
  });
  const first = reads.request('refresh');
  fail(new Error('network'));
  await first;
  expect(failures).toHaveLength(1);

  const second = reads.request('refresh');
  reads.discard();
  fail(new Error('aborted'));
  await second;
  expect(failures, 'A discarded read must not report a failure.').toHaveLength(1);
});

test('an event-only follow-up waits while the view is suspended; a refresh still reads', async () => {
  const view = heldLiveReads();
  void view.reads.request('event');
  const echo = view.reads.request('event');
  view.suspend(true);

  await readAt(view.started, 0).answer('before dialog');
  await echo;
  expect(view.committed).toEqual(['before dialog']);
  expect(view.started, 'An open dialog must keep the event follow-up for its catch-up.').toHaveLength(1);
  expect(view.reading.at(-1)).toBe(false);

  void view.reads.request('event');
  void view.reads.request('refresh');
  await readAt(view.started, 1).answer('dropped');
  expect(view.started, 'A refresh bypasses the suspension, as refresh() always did.').toHaveLength(3);
});

test('a reader learns that a refresh replaced it, so its side effects stay out', () => {
  const view = heldLiveReads();
  void view.reads.request('event');
  expect(readAt(view.started, 0).isCurrent()).toBe(true);
  void view.reads.request('event');
  expect(readAt(view.started, 0).isCurrent(), 'An event lets the read in flight commit.').toBe(true);

  void view.reads.request('refresh');
  expect(readAt(view.started, 0).isCurrent(), 'A refresh drops the read in flight without aborting it.').toBe(
    false,
  );
  expect(readAt(view.started, 0).signal.aborted).toBe(false);
});
