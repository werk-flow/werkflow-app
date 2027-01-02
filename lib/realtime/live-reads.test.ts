import { expect, test } from 'bun:test';
import { createLiveReads, type LiveReads } from './live-reads';

type HeldRead = {
  readKey: string;
  signal: AbortSignal;
  answer: (value: string) => Promise<void>;
  reject: (error: Error) => Promise<void>;
};

/** Drains the queued continuations: a read's commit and a follow-up it starts. */
const drained = (): Promise<void> => new Promise<void>((done) => setImmediate(done));

/** A live view whose reads wait until the test answers them, recording what each step did. */
function heldLiveReads(): {
  reads: LiveReads;
  started: HeldRead[];
  committed: string[];
  failed: unknown[];
  reading: boolean[];
  setReadKey: (key: string) => void;
  suspend: (on: boolean) => void;
  holdResults: (on: boolean) => void;
  heldResults: () => number;
} {
  const started: HeldRead[] = [];
  const committed: string[] = [];
  const failed: unknown[] = [];
  const reading: boolean[] = [];
  let readKey = 'inputs-a';
  let suspended = false;
  let holding = false;
  let held = 0;
  const reads = createLiveReads<string>({
    read: (signal) =>
      new Promise<string>((resolve, reject) => {
        started.push({
          readKey,
          signal,
          answer: async (value) => {
            resolve(value);
            await drained();
          },
          reject: async (error) => {
            reject(error);
            await drained();
          },
        });
      }),
    readKey: () => readKey,
    reading: (on) => reading.push(on),
    commit: (result) => committed.push(result),
    fail: (error) => failed.push(error),
    holdFollowUp: () => suspended,
    holdEventResult: () => {
      if (holding) held += 1;
      return holding;
    },
  });
  return {
    reads,
    started,
    committed,
    failed,
    reading,
    setReadKey: (key) => (readKey = key),
    suspend: (on) => (suspended = on),
    holdResults: (on) => (holding = on),
    heldResults: () => held,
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

test('a second save keeps a current event read without restarting it', async () => {
  const view = heldLiveReads();
  void view.reads.request('event');
  view.reads.invalidate();
  await readAt(view.started, 0).answer('colleague');
  expect(view.committed).toEqual(['colleague']);
  expect(view.started).toHaveLength(1);
});

test('a second save replaces a stale read when an event waits behind it', async () => {
  const view = heldLiveReads();
  void view.reads.request('refresh');
  void view.reads.request('event');
  view.reads.invalidate();
  await readAt(view.started, 0).answer('stale');
  await readAt(view.started, 1).answer('colleague');
  expect(view.committed).toEqual(['colleague']);
  view.reads.invalidate();
  expect(view.started).toHaveLength(2);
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
    holdEventResult: () => false,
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

test('an event result that lands while the user drags or types never commits; a refresh result does', async () => {
  const view = heldLiveReads();
  void view.reads.request('event');
  view.holdResults(true);
  await readAt(view.started, 0).answer('während der Eingabe');
  expect(view.committed, 'A read started before the typing must not move the rows under it.').toEqual([]);
  expect(view.heldResults()).toBe(1);

  const save = view.reads.request('refresh');
  await readAt(view.started, 1).answer('nach dem Speichern');
  await save;
  expect(view.committed, 'The own save still shows its result while the user types.').toEqual([
    'nach dem Speichern',
  ]);
});

test('a replace aborts the read in flight for the same inputs and reads at once', async () => {
  const view = heldLiveReads();
  void view.reads.request('refresh');
  let answered = false;
  void view.reads.request('event').then(() => (answered = true));
  const replaced = view.reads.request('replace');

  expect(readAt(view.started, 0).signal.aborted, 'A retry must not wait behind a stuck read.').toBe(true);
  expect(view.started, 'The replacing read starts without waiting.').toHaveLength(2);

  await readAt(view.started, 1).answer('replacement');
  await replaced;
  expect(answered, 'A requester waiting for the replaced read is answered by the new one.').toBe(true);
  await readAt(view.started, 0).answer('stuck');
  expect(view.committed, 'The replaced read never commits, even when it answers late.').toEqual([
    'replacement',
  ]);
  expect(view.started).toHaveLength(2);
  expect(view.reading.at(-1)).toBe(false);
});

test('a refresh in the microtask after a reader returns drops its answer: nothing it learned applies', async () => {
  // A reader returns what it learned beyond its data with its result; only the commit applies it.
  type Learned = { answer: string; apply: () => void };
  const applied: string[] = [];
  const failures: unknown[] = [];
  const network: PromiseWithResolvers<string>[] = [];
  const reads = createLiveReads<Learned>({
    read: async () => {
      const call = Promise.withResolvers<string>();
      network.push(call);
      const answer = await call.promise;
      return { answer, apply: () => applied.push(answer) };
    },
    readKey: () => 'inputs-a',
    reading: () => undefined,
    commit: (result) => result.apply(),
    fail: (error) => failures.push(error),
    holdFollowUp: () => false,
    holdEventResult: () => false,
  });
  void reads.request('event');
  const first = network[0];
  if (!first) throw new Error('The first read never started.');

  // The reader resumes and returns; the refresh runs before the coordinator sees the result.
  first.resolve('before save');
  const refreshed = new Promise<void>((done) =>
    queueMicrotask(() => void reads.request('refresh').then(done)),
  );
  await new Promise<void>((drained) => setImmediate(drained));

  const followUp = network[1];
  if (!followUp) throw new Error('The follow-up read never started.');
  followUp.reject(new Error('offline'));
  await refreshed;

  expect(applied, 'An answer the refresh dropped must apply nothing, also when it returned first.').toEqual(
    [],
  );
  expect(failures, 'The failed follow-up is the outcome the view reports.').toHaveLength(1);
});

test('a save waiting for a follow-up that a retry replaces stays pending until the replacement commits', async () => {
  const view = heldLiveReads();
  void view.reads.request('event');
  let saved = false;
  void view.reads.request('refresh').then(() => (saved = true));
  await readAt(view.started, 0).answer('before save');
  expect(view.started, 'The save waits for the follow-up its refresh queued.').toHaveLength(2);

  void view.reads.request('replace');
  expect(readAt(view.started, 1).signal.aborted, 'The retry aborts the follow-up.').toBe(true);
  await readAt(view.started, 1).answer('aborted follow-up');
  expect(saved, 'The aborted follow-up must not answer the save before the replacement did.').toBe(false);
  expect(view.committed).toEqual([]);

  await readAt(view.started, 2).answer('replacement');
  expect(saved, 'The replacement answers the save once it commits.').toBe(true);
  expect(view.committed).toEqual(['replacement']);
  expect(view.reading.at(-1)).toBe(false);
});

test('a save waiting for a follow-up that a retry replaces is answered once the replacement fails', async () => {
  const view = heldLiveReads();
  void view.reads.request('event');
  let saved = false;
  void view.reads.request('refresh').then(() => (saved = true));
  await readAt(view.started, 0).answer('before save');
  void view.reads.request('replace');
  await readAt(view.started, 1).reject(new Error('aborted'));
  expect(saved, 'The aborted follow-up must not answer the save before the replacement did.').toBe(false);
  expect(view.failed, 'The aborted follow-up reports no failure.').toEqual([]);

  const offline = new Error('offline');
  await readAt(view.started, 2).reject(offline);
  expect(view.failed, 'The failed replacement is the outcome the view reports.').toEqual([offline]);
  expect(saved, 'A failed replacement answers the save, as any failed read answers its requesters.').toBe(
    true,
  );
  expect(view.reading.at(-1)).toBe(false);
});

test('the request that started a read a retry replaces waits for the replacement', async () => {
  const view = heldLiveReads();
  let loaded = false;
  void view.reads.request('refresh').then(() => (loaded = true));
  const retried = view.reads.request('replace');

  await readAt(view.started, 0).answer('stuck');
  expect(loaded, 'The replaced read answers nobody.').toBe(false);
  await readAt(view.started, 1).answer('replacement');
  await retried;
  expect(loaded).toBe(true);
  expect(view.committed).toEqual(['replacement']);
});
