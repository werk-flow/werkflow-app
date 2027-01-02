import { describe, expect, test } from 'bun:test';

import type { RealtimeChangeEvent } from './events';
import { createSaveEchoes, type SaveEcho } from './save-echoes';

const OCCURRENCE = 'cc06acb0-729b-4445-8e1b-50e65bd983ff';
const SAVE_COMMIT = '2026-12-18T21:43:04.968Z';

function event(
  table: RealtimeChangeEvent['table'],
  row: Record<string, unknown> | null,
  commitTimestamp: string | undefined,
): RealtimeChangeEvent {
  return {
    table,
    eventType: row ? 'UPDATE' : 'DELETE',
    new: row,
    old: row ? null : { id: 'gone' },
    ...(commitTimestamp ? { commitTimestamp } : {}),
  };
}

// The save wrote its occurrence and job j1, nothing else.
const saved: SaveEcho = {
  names: (change) =>
    change.table === 'planning_occurrences' && change.new?.id === OCCURRENCE && change.new.version === 2,
  wrote: (change) => change.new?.id === OCCURRENCE || change.new?.id === 'j1',
};
const echo = event('planning_occurrences', { id: OCCURRENCE, version: 2 }, SAVE_COMMIT);
const ownJob = event('jobs', { id: 'j1' }, SAVE_COMMIT);

describe("a save's echo", () => {
  test('a transport failure releases only the saving view’s matching events', async () => {
    const echoes = createSaveEchoes();
    const answer = Promise.withResolvers<void>();
    const save = echoes.track('planning_occurrences', [OCCURRENCE], answer.promise, () => saved);
    const judged: boolean[] = [];
    const judge = () => judged.push(echoes.covers(echo));
    expect(createSaveEchoes().heldForSave(echo, judge)).toBe(false);
    expect(echoes.heldForSave(ownJob, judge)).toBe(false);
    expect(echoes.heldForSave(echo, judge)).toBe(true);
    answer.reject(new Error('offline'));
    await expect(save).rejects.toThrow('offline');
    expect(judged).toEqual([false]);
    expect(echoes.heldForSave({ ...echo }, judge)).toBe(false);
  });

  test('the named echo and the rows the save wrote in its transaction are covered', () => {
    const echoes = createSaveEchoes();
    echoes.expect(saved, 0);
    expect(echoes.covers(echo, 600)).toBe(true);
    expect(echoes.covers(ownJob, 600)).toBe(true);
  });

  test('another row in the same millisecond reads', () => {
    const echoes = createSaveEchoes();
    echoes.expect(saved, 0);
    expect(echoes.covers(echo, 600)).toBe(true);
    expect(echoes.covers(event('jobs', { id: 'j2' }, SAVE_COMMIT), 600)).toBe(false);
  });

  test('another transaction reads, also one that committed earlier and arrives after the echo', () => {
    const echoes = createSaveEchoes();
    echoes.expect(saved, 0);
    expect(echoes.covers(echo, 600)).toBe(true);
    expect(echoes.covers(event('jobs', { id: 'j1' }, '2026-12-18T21:43:04.951Z'), 610)).toBe(false);
    expect(echoes.covers(event('jobs', { id: 'j1' }, '2026-12-18T21:43:05.002Z'), 620)).toBe(false);
  });

  test('nothing is covered before the echo arrives, by another version, or without a commit timestamp', () => {
    const echoes = createSaveEchoes();
    echoes.expect(saved, 0);
    expect(echoes.covers(ownJob, 100)).toBe(false);
    expect(
      echoes.covers(event('planning_occurrences', { id: OCCURRENCE, version: 3 }, SAVE_COMMIT), 100),
    ).toBe(false);
    expect(echoes.covers(event('planning_occurrences', { id: OCCURRENCE, version: 2 }, undefined), 100)).toBe(
      false,
    );
    // A synthetic catch-up carries no rows and no commit.
    expect(echoes.covers(event('planning_occurrences', null, undefined), 100)).toBe(false);
  });

  test('an echo covers once and expires with its lifetime', () => {
    const echoes = createSaveEchoes();
    echoes.expect(saved, 0);
    expect(echoes.covers(echo, 600)).toBe(true);
    expect(echoes.covers(ownJob, 60_600)).toBe(true);
    expect(echoes.covers(ownJob, 60_601)).toBe(false);
    const late = createSaveEchoes();
    late.expect(saved, 0);
    expect(late.covers(echo, 60_001)).toBe(false);
  });
});
