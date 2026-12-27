// Rule test: the runner judges every lab record of a run against the reviewed references.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';

import { initialLabReference, type LabReferences } from './lab-counts';
import {
  LAB_ARCHIVE,
  LAB_MEASUREMENT_VERSION,
  labObservationSchema,
  type LabObservation,
} from './lab-record';
import { checkLabEvidence, readLabObservations } from './lab-evidence';
import { scriptNameBytes } from './lab-shapes';
import { getLabStep, LAB_METRICS, type LabMetric } from './lab-steps';
import { temporaryDirectory } from './temporary-directory';

const STEP = getLabStep('lab.field.checklist-tick');

function observation(overrides: Partial<Record<LabMetric, number>> = {}): LabObservation {
  const counts = labObservationSchema.shape.counts.parse(
    Object.fromEntries(LAB_METRICS.map((metric) => [metric, 2])),
  );
  return {
    stepId: STEP.id,
    stepVersion: STEP.version,
    labMeasurementVersion: LAB_MEASUREMENT_VERSION,
    buildId: 'build',
    context: {
      measurementDigest: 'a'.repeat(64),
      workloadDigest: 'b'.repeat(64),
      browser: 'chromium',
      browserVersion: '140',
      viewport: STEP.viewport,
      cpuThrottle: STEP.cpuThrottle,
      role: STEP.role,
      backend: 'local',
    },
    counts: { ...counts, routeRenders: 1, ...overrides },
    payloads: [
      {
        shape: 'action:/auftraege/[jobNumber]',
        requests: 1,
        encodedBytes: 900,
        decodedBytes: 9_000,
        rows: null,
      },
    ],
    wallClockMs: 300,
    recordedAt: '2026-10-09T08:00:00.000Z',
  };
}

function references(calibrated: LabObservation = observation()): LabReferences {
  const runs = ['r1', 'r2', 'r3', 'r4', 'r5'];
  return {
    version: 2,
    steps: [
      initialLabReference({
        step: STEP,
        observations: runs.map(() => calibrated),
        runKeys: runs,
        buildId: 'build',
        gated: ['requests', 'routeRenders'],
        reason: 'five test runs',
      }).reference,
    ],
    gatedMetrics: [
      { metric: 'requests', stability: 's', relevance: 'r', runKeys: ['r1'] },
      { metric: 'routeRenders', stability: 's', relevance: 'r', runKeys: ['r1'] },
    ],
    rejectedMetrics: [],
  };
}

function run(lines: readonly string[]): string {
  const directory = temporaryDirectory('lab-evidence-');
  writeFileSync(join(directory, LAB_ARCHIVE), lines.map((line) => `${line}\n`).join(''));
  return directory;
}

function check(lines: readonly string[], enforceCeilings: boolean, base = references()) {
  return checkLabEvidence({
    directory: run(lines),
    runKey: 'run-key',
    requiredSteps: [STEP.id],
    references: base,
    enforceCeilings,
  });
}

// scripts/verify.ts enforces ceilings in every plan: CI's change plan, an explicit --group and release.
const ENFORCED = true;
const RECORDED = false;

describe('lab evidence', () => {
  test('a record within its reference passes and prints its table', () => {
    const result = check([JSON.stringify(observation())], ENFORCED);
    expect(result.problems).toEqual([]);
    expect(result.table[0]).toContain(STEP.id);
  });

  test('a missing, duplicated, malformed or foreign record fails in every mode', () => {
    expect(check([], RECORDED).problems.join()).toContain('recorded 0 lab records');
    const twice = JSON.stringify(observation());
    expect(check([twice, twice], RECORDED).problems.join()).toContain('recorded 2 lab records');
    expect(check(['{"stepId":'], RECORDED).problems.join()).toContain('malformed');
    const foreign = JSON.stringify({ ...observation(), stepId: 'lab.field.clock-in' });
    expect(check([JSON.stringify(observation()), foreign], RECORDED).problems.join()).toContain(
      'not a step of this group',
    );
  });

  test('a regression fails when ceilings are enforced and is a note otherwise', () => {
    const regressed = [JSON.stringify(observation({ requests: 5 }))];
    expect(check(regressed, ENFORCED).problems.join()).toContain('regressed');
    expect(check(regressed, RECORDED).problems).toEqual([]);
    expect(check(regressed, RECORDED).overTarget.join()).toContain('regressed');
  });

  // 2026-11-08: werk-flow/werkflow-app#280 lowered a count, CI passed it as a note, and the
  // stale reference failed the next release run on another machine.
  describe('against a reference of 50 requests with a tolerance of one', () => {
    const base = references(observation({ requests: 50 }));
    const judge = (requests: number, enforceCeilings = ENFORCED) =>
      check([JSON.stringify(observation({ requests }))], enforceCeilings, base);

    test('a fall beyond the tolerance fails where ceilings count and names the step, metric and ratchet', () => {
      const problem = judge(48).problems.join();
      expect(problem).toContain(`${STEP.id} requests fell to 48, below its floor 49`);
      expect(problem).toContain('bun scripts/lab-counts.ts ratchet --run run-key');
      expect(problem).toContain(`bun scripts/lab-counts.ts accept --run <that run> --step ${STEP.id}`);
      expect(judge(48, RECORDED).problems).toEqual([]);
      expect(judge(48, RECORDED).overTarget.join()).toContain('ratchet --run run-key');
    });

    test('a fall or rise within the tolerance passes, as a machine that measures one off must', () => {
      expect(judge(49).problems).toEqual([]);
      expect(judge(51).problems).toEqual([]);
    });

    test('a rise beyond the tolerance still fails as a regression', () => {
      expect(judge(52).problems.join()).toContain(
        `${STEP.id} requests is regressed: 52 against reference 50`,
      );
    });
  });

  // 2026-12-25: nine merge queue runs failed because the bundler packed the same code into one file more or fewer.
  describe('against a reference of 14 requests and 36 script files of 668,600 bytes', () => {
    const start = (files: number, bytes: number, others = 14): string => {
      const plain = observation({ requests: others + files });
      const script = {
        shape: 'script',
        requests: files,
        encodedBytes: bytes,
        decodedBytes: null,
        rows: null,
      };
      return JSON.stringify({ ...plain, payloads: files ? [...plain.payloads, script] : plain.payloads });
    };
    const base = references(readLabObservations(run([start(36, 668_600)])).observations[0]);
    const judge = (line: string) => check([line], ENFORCED, base).problems.join();

    test('the same code in up to three files more, or in fewer files, passes', () => {
      expect(judge(start(37, 670_700))).toBe('');
      expect(judge(start(39, 670_700))).toBe('');
      expect(judge(start(34, 640_000))).toBe('');
      expect(judge(start(0, 0))).toBe('');
    });

    test('a fourth extra file fails', () => {
      expect(judge(start(40, 670_700))).toContain(
        `${STEP.id} script#requests is regressed: 40 against reference 36 (ceiling 39)`,
      );
    });

    test('more code fails at any number of files', () => {
      for (const files of [35, 36, 37])
        expect(judge(start(files, 690_000))).toContain('script#encodedBytes is grew: 690000');
    });

    test('two requests more or fewer beside the files still fail, also when the total stays the same', () => {
      expect(judge(start(34, 668_600, 16))).toContain('requests is regressed: 16 against reference 14');
      expect(judge(start(38, 668_600, 12))).toContain('requests fell to 12');
    });
  });

  // 2026-12-26: one shell file more, which 19 components listed, cost 157 bytes and failed `action:/dashboard`.
  describe('against a reference of one action answer', () => {
    const answer = (files: number, data: string): string => {
      const ids = Array.from({ length: files }, (_, index) => index + 10);
      const names = ids.map((id) => `${id}:"static/chunks/1m-bnw7kja-7t.js"\n`);
      const list = ids.map((id) => `"$${id}"`).join();
      const components = Array.from({ length: 19 }, (_, index) => `${index + 40}:I[1,[${list}],"default"]\n`);
      return `${names.join('')}${components.join('')}1:"${data}"\n`;
    };
    const step = (body: string): string => {
      const plain = observation();
      const names = scriptNameBytes(body);
      const payloads = plain.payloads.map((payload) => ({
        ...payload,
        decodedBytes: body.length - names,
        scriptNameBytes: names,
      }));
      return JSON.stringify({ ...plain, payloads });
    };
    const data = 'd'.repeat(9_000);
    const before = answer(5, data);
    const split = answer(10, data);
    const base = references(readLabObservations(run([step(before)])).observations[0]);
    const judge = (body: string) => check([step(body)], ENFORCED, base);

    test('more script files leave the judged size as it was, and the full size is printed', () => {
      expect(split.length - before.length).toBeGreaterThan(512);
      const { problems, table } = judge(split);
      expect(problems).toEqual([]);
      expect(table.join('\n')).toMatch(/#decodedBytes \| (\d+) \| \1 \| 0 /);
      expect(table.join('\n')).toContain(`#withScriptNames | — | ${split.length} |`);
    });

    test('the same number of bytes of data more still fails', () => {
      const more = 'd'.repeat(split.length - before.length);
      expect(judge(answer(5, data + more)).problems.join()).toContain('#decodedBytes is grew');
    });
  });

  test('a payload that shrank below its floor asks to confirm nothing is missing', () => {
    const shrunk = observation();
    const payload = {
      ...shrunk.payloads[0],
      shape: 'action:/auftraege/[jobNumber]',
      requests: 1,
      encodedBytes: 900,
      decodedBytes: 1_000,
      rows: null,
    };
    const result = check([JSON.stringify({ ...shrunk, payloads: [payload] })], ENFORCED);
    expect(result.problems.join()).toContain('confirm nothing is missing');
  });

  // 2026-11-01: a type-only edit moved the workload digest, and every lab step
  // of CI passed for days with no comparison (werk-flow/werkflow-app#151).
  test('a record without a reference fails a required step wherever ceilings count', () => {
    const other = {
      ...observation(),
      context: { ...observation().context, measurementDigest: 'c'.repeat(64) },
    };
    const judge = (enforceCeilings: boolean, comparison: 'required' | 'calibrating' = 'required') =>
      checkLabEvidence({
        directory: run([JSON.stringify(other)]),
        runKey: 'run-key',
        requiredSteps: [STEP.id],
        references: references(),
        steps: [{ ...STEP, comparison }],
        enforceCeilings,
      });
    expect(judge(true).problems.join()).toContain('no reviewed lab reference');
    expect(judge(false).problems).toEqual([]);
    expect(judge(false).overTarget.join()).toContain('no reviewed lab reference');
    expect(judge(true, 'calibrating').problems).toEqual([]);
  });
});

test('a required step that the registry does not know fails every mode', () => {
  const result = checkLabEvidence({
    directory: run([JSON.stringify(observation())]),
    runKey: 'run-key',
    requiredSteps: [STEP.id],
    references: references(),
    steps: [],
    enforceCeilings: false,
  });
  expect(result.problems.join()).toContain('not a registered lab step');
});
