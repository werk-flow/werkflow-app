import { expect, jest, test } from 'bun:test';
import type { RealtimeChangeEvent } from './events';
import { ownWrites } from './own-writes';

/** The hold bound lib/realtime/own-writes.ts documents: one second, inside the two-second live target. */
const OWN_SAVE_HOLD_MS = 1_000;

const saved = '2026-10-22T09:15:00.123456+00:00';
const jobEvent = (
  updatedAt: unknown,
  table: RealtimeChangeEvent['table'] = 'jobs',
  id = 'job-1',
): RealtimeChangeEvent => ({
  table,
  eventType: 'UPDATE',
  new: { id, organization_id: 'org-1', updated_at: updatedAt },
  old: { id, organization_id: 'org-1' },
});

/** A save that runs until the test leaves the page; leaving settles it, so no later test sees it running. */
function saveUntilPageLeaves(): { leave: () => Promise<void> } {
  let settle: () => void = () => undefined;
  const saving = ownWrites.track(new Promise<void>((resolve) => (settle = resolve)));
  return {
    leave: async () => {
      settle();
      await saving;
    },
  };
}

test('the Realtime spelling of the saved instant is covered, a millisecond cut or another value is not', () => {
  ownWrites.recorded({ success: true, job: { id: 'job-1', updatedAt: saved, client: null } }, 1_000);

  expect(ownWrites.covers(jobEvent('2026-10-22 11:15:00.123456+02'), 2_000)).toBe(true);
  expect(ownWrites.covers(jobEvent('2026-10-22T09:15:00.123456Z'), 2_000)).toBe(true);
  expect(ownWrites.covers(jobEvent('2026-10-22T09:15:00.123Z'), 2_000)).toBe(false);
  expect(ownWrites.covers(jobEvent('2026-10-22'), 2_000)).toBe(false);
  expect(ownWrites.covers(jobEvent(1_729_588_500_000), 2_000)).toBe(false);
});

test('an event of a row the save named is covered; another row, version, table or a catch-up is not', () => {
  ownWrites.recorded(
    { success: true, job: { id: 'job-1', updatedAt: saved, projectId: 'project-1' } },
    1_000,
  );

  // The same transaction's project, which the save names by reference.
  expect(ownWrites.covers(jobEvent(saved, 'projects', 'project-1'), 2_000)).toBe(true);
  // Another writer's transaction that started in the same microsecond.
  expect(ownWrites.covers(jobEvent(saved, 'jobs', 'job-2'), 2_000)).toBe(false);
  // A later save by someone else.
  expect(ownWrites.covers(jobEvent('2026-10-22T09:15:00.123457+00:00'), 2_000)).toBe(false);
  // A table whose updates need not move updated_at could carry an old stamp.
  expect(ownWrites.covers(jobEvent(saved, 'job_assignments'), 2_000)).toBe(false);
  expect(ownWrites.covers({ table: 'jobs', eventType: 'UPDATE', new: null, old: null }, 2_000)).toBe(false);
});

test('a recorded stamp stops covering after its lifetime', () => {
  ownWrites.recorded([{ id: 'job-1', updated_at: saved }], 1_000_000);
  expect(ownWrites.covers(jobEvent(saved), 1_060_000)).toBe(true);
  expect(ownWrites.covers(jobEvent(saved), 1_060_001)).toBe(false);
});

test('an echo that beats the save response waits for the save and is then covered', async () => {
  let respond: (result: unknown) => void = () => undefined;
  const save = ownWrites.track(new Promise((resolve) => (respond = resolve)));
  const judged: boolean[] = [];
  const echo = jobEvent(saved, 'jobs', 'job-echo');

  expect(ownWrites.heldForSave(echo, () => judged.push(ownWrites.covers(echo)))).toBe(true);
  expect(judged).toEqual([]);
  respond({ success: true, job: { id: 'job-echo', updatedAt: saved } });
  await save;

  expect(judged).toEqual([true]);
  expect(ownWrites.heldForSave(echo, () => undefined)).toBe(false);
});

test('a failed save releases the events it held, and only a stamped event waits', async () => {
  let fail: (error: Error) => void = () => undefined;
  const save = ownWrites.track(new Promise((_, reject) => (fail = reject)));
  const released: string[] = [];

  expect(ownWrites.heldForSave(jobEvent(saved, 'job_assignments'), () => released.push('unstamped'))).toBe(
    false,
  );
  expect(ownWrites.heldForSave(jobEvent(saved), () => released.push('jobs'))).toBe(true);
  fail(new Error('offline'));
  await expect(save).rejects.toThrow('offline');

  expect(released).toEqual(['jobs']);
});

test('a save that never settles holds events for the bound only, then releases and holds nothing', async () => {
  jest.useFakeTimers();
  const page = saveUntilPageLeaves();
  try {
    const released: string[] = [];
    expect(ownWrites.heldForSave(jobEvent(saved), () => released.push('colleague'))).toBe(true);

    jest.advanceTimersByTime(OWN_SAVE_HOLD_MS - 1);
    expect(released).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(released).toEqual(['colleague']);
    expect(ownWrites.heldForSave(jobEvent(saved), () => released.push('later'))).toBe(false);
  } finally {
    await page.leave();
    jest.useRealTimers();
  }
});

test('an event waits until the bound of the newest save running when it arrived, not an earlier save’s', async () => {
  jest.useFakeTimers();
  const pages: Array<{ leave: () => Promise<void> }> = [];
  try {
    const released: string[] = [];
    // Save A starts; a colleague's change arrives 900 ms in and waits until A's bound at 1,000 ms.
    pages.push(saveUntilPageLeaves());
    jest.advanceTimersByTime(900);
    expect(
      ownWrites.heldForSave(jobEvent(saved, 'jobs', 'job-colleague'), () => released.push('colleague')),
    ).toBe(true);
    // Save B starts at 920 ms; its echo arrives at 970 ms and waits until B's bound at 1,920 ms.
    jest.advanceTimersByTime(20);
    pages.push(saveUntilPageLeaves());
    jest.advanceTimersByTime(50);
    expect(ownWrites.heldForSave(jobEvent(saved, 'jobs', 'job-echo'), () => released.push('echo'))).toBe(
      true,
    );

    jest.advanceTimersByTime(30);
    expect(released).toEqual(['colleague']);
    jest.advanceTimersByTime(919);
    expect(released).toEqual(['colleague']);
    jest.advanceTimersByTime(1);
    expect(released).toEqual(['colleague', 'echo']);
  } finally {
    for (const page of pages) await page.leave();
    jest.useRealTimers();
  }
});

test('an event waits once: overlapping saves cannot hold it again after its release', async () => {
  jest.useFakeTimers();
  const pages: Array<{ leave: () => Promise<void> }> = [];
  try {
    const colleague = jobEvent(saved, 'jobs', 'job-colleague');
    const released: string[] = [];
    const judge = (): void => {
      if (!ownWrites.heldForSave(colleague, judge)) released.push('judged');
    };
    pages.push(saveUntilPageLeaves());
    judge();
    jest.advanceTimersByTime(OWN_SAVE_HOLD_MS - 100);
    pages.push(saveUntilPageLeaves());
    jest.advanceTimersByTime(100);

    expect(released).toEqual(['judged']);
  } finally {
    for (const page of pages) await page.leave();
    jest.useRealTimers();
  }
});

test('every listener of one echo waits for the save, and each judges it once on release', async () => {
  let respond: (result: unknown) => void = () => undefined;
  const save = ownWrites.track(new Promise((resolve) => (respond = resolve)));
  const echo = jobEvent(saved, 'documents', 'document-1');
  const judged: string[] = [];
  const listener = (name: string) => (): void => {
    if (!ownWrites.heldForSave(echo, listener(name))) judged.push(`${name}: ${ownWrites.covers(echo)}`);
  };

  listener('overview')();
  listener('documents')();
  expect(judged).toEqual([]);
  respond({ success: true, document: { id: 'document-1', updatedAt: saved } });
  await save;

  expect(judged).toEqual(['overview: true', 'documents: true']);
});

test('a plan waits only for inserts of this job and item, and covers only its own new line', async () => {
  jest.useFakeTimers();
  const answer = Promise.withResolvers<{ success: true; lineId: string }>();
  const target = { table: 'job_material_lines', jobId: 'job-1', itemId: 'article' } as const;
  const dialog = saveUntilPageLeaves();
  const plan = ownWrites.track(answer.promise, target);
  const event = (id: string, jobId = 'job-1', itemId = 'article'): RealtimeChangeEvent => ({
    table: target.table,
    eventType: 'INSERT',
    new: { id, job_id: jobId, item_id: itemId, updated_at: saved },
    old: null,
  });
  const released: string[] = [];
  const listen = (change: RealtimeChangeEvent) => {
    const judge = () => {
      if (!ownWrites.heldForSave(change, judge) && !ownWrites.covers(change))
        released.push(String(change.new?.id));
    };
    judge();
  };
  try {
    jest.advanceTimersByTime(900);
    listen(event('other-job', 'job-2'));
    listen(event('other-article', 'job-1', 'article-2'));
    listen(event('colleague'));
    listen(event('planned'));
    jest.advanceTimersByTime(100);
    expect(released).toEqual(['other-job', 'other-article']);
    jest.advanceTimersByTime(700);
    answer.resolve({ success: true, lineId: 'planned' });
    await plan;
    expect(released).toEqual(['other-job', 'other-article', 'colleague']);
    expect(ownWrites.covers(event('planned'))).toBe(true);
    expect(ownWrites.covers({ ...event('planned'), eventType: 'UPDATE' })).toBe(false);
    // A second booking in the dialog cannot renew its hold on unrelated rows.
    const second = ownWrites.track(Promise.resolve({ success: false }), target);
    expect(ownWrites.heldForSave(jobEvent(saved), () => undefined)).toBe(false);
    await second;
  } finally {
    await dialog.leave();
    jest.useRealTimers();
  }
});

test('a running tick holds only its own row and a lead’s holding, never another change', async () => {
  const answer = Promise.withResolvers<void>();
  const tick = ownWrites.track(answer.promise, { table: 'job_instruction_items', id: 'item' });
  const released: string[] = [];
  const held = (event: RealtimeChangeEvent, name: string) =>
    ownWrites.heldForSave(event, () => released.push(name));
  try {
    expect(held(jobEvent(saved, 'job_instruction_items', 'item'), 'own step')).toBe(true);
    expect(held(jobEvent(saved, 'work_leads', 'lead'), 'holding')).toBe(true);
    // The tick’s answer renders no page, so nothing else has a reason to wait for it.
    expect(held(jobEvent(saved, 'job_instruction_items', 'other-item'), 'other step')).toBe(false);
    expect(held(jobEvent(saved), 'job')).toBe(false);
    expect(held({ ...jobEvent(saved, 'work_leads', 'lead'), eventType: 'INSERT' }, 'new lead')).toBe(false);
  } finally {
    answer.resolve();
    await tick;
  }
  expect(released).toEqual(['own step', 'holding']);
});

test('a saved tick covers the touch of a lead’s holding at its exact stamp, never another person’s', async () => {
  const stamp = '2026-10-22T09:16:00.123456+00:00';
  const step = { id: 'led-item', jobId: 'job-1', updatedAt: stamp };
  const target = { table: 'job_instruction_items', id: step.id } as const;
  const touch = jobEvent('2026-10-22 11:16:00.123456+02', 'work_leads', 'lead');

  // The same stamp from a save that is no tick, or from a refused tick, covers no holding.
  await ownWrites.track(Promise.resolve({ success: true, item: step, tickedAt: stamp }));
  await ownWrites.track(Promise.resolve({ success: false, item: step, tickedAt: stamp }), target);
  // The answered row carries a colleague’s later change, and the step already had the wanted state.
  await ownWrites.track(Promise.resolve({ success: true, item: step, tickedAt: null }), target);
  expect(ownWrites.covers(touch)).toBe(false);

  // The answer names its own transaction, also when a colleague changed the row before it was read.
  const later = { ...step, updatedAt: '2026-10-22T09:16:01.5+00:00' };
  await ownWrites.track(Promise.resolve({ success: true, item: later, tickedAt: stamp }), target);
  expect(ownWrites.covers(touch)).toBe(true);
  expect(ownWrites.covers(jobEvent(later.updatedAt, 'work_leads', 'lead'))).toBe(false);
  expect(ownWrites.covers(jobEvent('2026-10-22T09:16:00.123457Z', 'work_leads', 'lead'))).toBe(false);
  expect(ownWrites.covers({ ...touch, eventType: 'INSERT' })).toBe(false);
  // Another row in the same microsecond stays another writer’s.
  expect(ownWrites.covers(jobEvent(stamp, 'jobs', 'job-2'))).toBe(false);
});

test('a tick covers its own step only, at the stamp of its own transaction', async () => {
  const target = { table: 'job_instruction_items', id: 'step-a' } as const;
  const [own, reorder] = ['2026-10-22T09:17:00.1+00:00', '2026-10-22T09:17:01.2+00:00'];
  // A colleague moved both steps just before the row was read, and the row names the step before it.
  const item = { id: 'step-a', updatedAt: reorder, predecessors: [{ id: 'step-b' }] };
  const covers = (stamp: string, id: string) =>
    ownWrites.covers(jobEvent(stamp, 'job_instruction_items', id));

  await ownWrites.track(Promise.resolve({ success: true, item, tickedAt: null }), target);
  expect(covers(reorder, 'step-a')).toBe(false);
  expect(covers(reorder, 'step-b')).toBe(false);

  await ownWrites.track(Promise.resolve({ success: true, item, tickedAt: own }), target);
  expect(covers(own, 'step-a')).toBe(true);
  expect(covers(own, 'step-b')).toBe(false);
  expect(covers(reorder, 'step-a')).toBe(false);
  expect(covers(reorder, 'step-b')).toBe(false);
});

test('the tab counts its saved ticks, and an unknown outcome counts as saved', async () => {
  const target = { table: 'job_instruction_items', id: 'counted' } as const;
  const start = ownWrites.savedTicks();
  await ownWrites.track(Promise.resolve({ success: false, error: 'not_authorized' }), target);
  await ownWrites.track(Promise.resolve({ success: true }), { table: 'jobs', id: 'job-1' });
  await ownWrites.track(Promise.resolve({ success: true }));
  expect(ownWrites.savedTicks()).toBe(start);

  await ownWrites.track(Promise.resolve({ success: true }), target);
  expect(ownWrites.savedTicks()).toBe(start + 1);
  // The connection broke before the answer: the server may have saved the tick.
  await expect(ownWrites.track(Promise.reject(new Error('offline')), target)).rejects.toThrow('offline');
  expect(ownWrites.savedTicks()).toBe(start + 2);
  // The write went through, and only the read of the saved row failed.
  await ownWrites.track(Promise.resolve({ success: false, error: 'fetch_failed' }), target);
  expect(ownWrites.savedTicks()).toBe(start + 3);
});

test('waiting for the running ticks tells whether one of them was saved', async () => {
  const target = { table: 'job_instruction_items', id: 'running' } as const;
  expect(await ownWrites.runningTicksSaved()).toBe(false);

  const [refused, accepted] = [Promise.withResolvers<unknown>(), Promise.withResolvers<unknown>()];
  void ownWrites.track(refused.promise, target);
  const onlyRefused = ownWrites.runningTicksSaved();
  void ownWrites.track(accepted.promise, target);
  const both = ownWrites.runningTicksSaved();
  accepted.resolve({ success: true });
  refused.resolve({ success: false });

  expect(await onlyRefused).toBe(false);
  expect(await both).toBe(true);
  expect(await ownWrites.runningTicksSaved()).toBe(false);
});

test('a job transition covers only the named update at the exact transaction stamp', async () => {
  const target = { table: 'jobs', id: 'transition-job' } as const;
  const event = jobEvent('2026-10-22 11:15:00.123456+02', 'jobs', target.id);
  const answer = Promise.withResolvers<{ success: true; jobUpdatedAt: string }>();
  const saving = ownWrites.track(answer.promise, target);
  const released: boolean[] = [];
  expect(ownWrites.heldForSave(event, () => released.push(ownWrites.covers(event)))).toBe(true);
  const insert = { ...event, eventType: 'INSERT' } as const;
  const otherTable = jobEvent(saved, 'projects', target.id);
  const otherJob = jobEvent(saved, 'jobs', 'another-job');
  for (const change of [insert, otherTable, otherJob])
    expect(ownWrites.heldForSave(change, () => undefined)).toBe(false);
  answer.resolve({ success: true, jobUpdatedAt: saved });
  await saving;
  expect(released).toEqual([true]);
  expect(ownWrites.covers(event)).toBe(true);
  for (const change of [insert, otherTable, otherJob, jobEvent(null, 'jobs', target.id)])
    expect(ownWrites.covers(change)).toBe(false);
});
