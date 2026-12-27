import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

const MISSING = 'missing_clock';

/**
 * What counts before, and after each block of the day was deleted on its own: work and break in minutes
 * in the week and in the Zeitkonto, the billed hours of both jobs, and what blocks the month.
 */
const EXPECTED = {
  // `B 0` before is wrong, not a rule: the job's reader finds a day only by a clock-in on the job
  // (werk-flow/werkflow-planning#1192).
  'a break end that starts the next job': {
    before: ['450+30', '450+30', 'A 4', 'B 0'],
    deleted: [
      ['deleted', '210+0', '210+0', 'A 0', 'B 3.5'],
      ['deleted', '240+30', '240+30', 'A 4', 'B 0'],
    ],
  },
  // The start without an end stays one: the next block's start never becomes its end.
  'a start without an end before other work': {
    before: ['240+0', '240+0', 'A 0', 'B 4', MISSING],
    deleted: [
      ['deleted', '240+0', '240+0', 'A 0', 'B 4'],
      ['deleted', '0+0', '0+0', 'A 0', 'B 0', MISSING],
    ],
  },
  'three blocks that share their break ends': {
    before: ['480+60', '480+60', 'A 5.5', 'B 0'],
    deleted: [
      ['deleted', '240+30', '240+30', 'A 0', 'B 2.5'],
      ['deleted', '330+30', '330+30', 'A 5.5', 'B 0'],
      ['deleted', '390+60', '390+60', 'A 4', 'B 0'],
    ],
  },
  'work after a break without an end': {
    before: ['420+30', '420+30', 'A 4', 'B 3', MISSING],
    deleted: [
      ['deleted', '180+0', '180+0', 'A 0', 'B 3'],
      ['deleted', '240+30', '240+30', 'A 4', 'B 0', MISSING],
    ],
  },
  // The break end becomes the end of the first block, which nothing else ends any more.
  "a clock-in in the minute of the break's end": {
    before: ['450+30', '450+30', 'A 4', 'B 3.5'],
    deleted: [
      ['deleted', '210+0', '210+0', 'A 0', 'B 3.5'],
      ['deleted', '240+30', '240+30', 'A 4', 'B 0'],
    ],
  },
  'a corrected end': {
    before: ['390+30', '390+30', 'A 4', 'B 0'],
    deleted: [
      ['deleted', '150+0', '150+0', 'A 0', 'B 2.5'],
      ['stale_version', '390+30', '390+30', 'A 4', 'B 0'],
    ],
  },
  'work past midnight': {
    before: ['0+0', '360+0', 'A 0', 'B 0'],
    deleted: [['invalid_input', '0+0', '360+0', 'A 0', 'B 0']],
  },
  'clocked work beside the blocks': {
    before: ['510+30', '510+30', 'A 4', 'B 0'],
    deleted: [
      ['deleted', '270+0', '270+0', 'A 0', 'B 3.5'],
      ['deleted', '300+30', '300+30', 'A 4', 'B 0'],
    ],
  },
  'an end that a correction added': {
    before: ['450+30', '450+30', 'A 4', 'B 3.5'],
    deleted: [
      ['deleted', '210+0', '210+0', 'A 0', 'B 3.5'],
      ['stale_version', '450+30', '450+30', 'A 4', 'B 3.5'],
    ],
  },
  'running work': {
    before: ['0+0', '0+0', 'A 0', 'B 0', MISSING],
    deleted: [['deleted', '0+0', '0+0', 'A 0', 'B 0']],
  },
  // `450+240` before is wrong, not a rule: the week counts a break until the next clock-in, the Zeitkonto
  // counts none (werk-flow/werkflow-planning#1334).
  'a break without an end before other work': {
    before: ['450+240', '450+0', 'A 4', 'B 3.5', MISSING],
    deleted: [
      ['deleted', '210+0', '210+0', 'A 0', 'B 3.5'],
      ['deleted', '240+0', '240+0', 'A 4', 'B 0', MISSING],
    ],
  },
};

// docs/features/time-tracking.md, "Calendar edits": a deletion takes one block, and every other block
// keeps its time. entry-block-deletion.property.test.ts holds the rule on random days.
test('one block of each day is deleted, and every other one keeps its time', async () => {
  const child = Bun.spawn(
    [process.execPath, resolve(import.meta.dir, '../testing/fixtures/block-deletions.ts')],
    { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect(code, `${stdout}\n${stderr}`).toBe(0);
  expect(JSON.parse(stdout)).toEqual(EXPECTED);
});
