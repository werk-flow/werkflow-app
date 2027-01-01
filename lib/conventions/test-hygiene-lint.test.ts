// Rule test: the test-hygiene lint rules refuse wall-clock waits, polling loops, per-test timeouts, retries, unpinned clocks, fixed time limits and unquarantined skips, in every file family they own.
// check:changed scans package.json bunfig.toml .github/**/* supabase/tests/**/*
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';
import { formatQuarantines, quarantinesIn } from '../testing/quarantines';
import { trackedFiles } from '../testing/runner/tracked-files';
import { effectiveLintRules } from './effective-lint-rules';
import { repositoryRoot } from './product-sources';

const eslint = createProbeLinter();
const UNIT = 'lib/probe/probe.test.ts';
const SPEC = 'tests/golden/probe.spec.ts';
const CONTRACT = 'tests/ui-contracts/probe.spec.ts';
const SUPPORT = 'tests/golden/support/steps/probe.ts';

/** The lines one test-hygiene rule reports for a planted source; a parse error fails the probe. */
async function reported(rule: string, source: string, filePath = UNIT): Promise<number[]> {
  const [result] = await eslint.lintText(source, { filePath });
  const messages = result?.messages ?? [];
  expect(messages.filter((message) => message.fatal).map((message) => message.message)).toEqual([]);
  return messages
    .filter((message) => message.ruleId === `test-hygiene/${rule}`)
    .map((message) => message.line);
}

describe('test-hygiene/no-wall-clock-wait', () => {
  test('refuses every form of a sleep', async () => {
    const source = [
      'await new Promise((resolve) => setTimeout(resolve, 10));',
      "await new Promise<string>((resolve) => setTimeout(() => resolve('late'), 25));",
      'await new Promise((resolve) => { globalThis.setTimeout(resolve, 5); });',
      'await Bun.sleep(50);',
      'await page.waitForTimeout(300);',
      "import { setTimeout as sleep } from 'node:timers/promises';",
      "import { sleep as nap, Glob } from 'bun';",
    ].join('\n');
    expect(await reported('no-wall-clock-wait', source)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});

describe('test-hygiene/no-polling-loop', () => {
  test('refuses a loop that awaits and sleeps or checks a clock deadline', async () => {
    const source = [
      'while (!(await isReady())) await sleep(50);',
      'const deadline = Date.now() + 5_000;',
      'while (!existsSync(path)) {',
      '  if (Date.now() > deadline) throw new Error("missing");',
      '  await tick();',
      '}',
      'for (let attempt = 0; attempt < 2; attempt += 1) { await page.waitForTimeout(300); await open(); }',
      'do { await refresh(); } while (performance.now() < deadline);',
      'while (true) { await check(); const elapsed = Date.now() - start; if (elapsed > 1_000) break; }',
      'while (true) { await check(); const now = Date.now(); const elapsed = now - start; if (elapsed > 1_000) break; }',
    ].join('\n');
    expect(await reported('no-polling-loop', source, SUPPORT)).toEqual([1, 3, 7, 8, 9, 10]);
  });

  test('refuses a poll inside a loop over items', async () => {
    const source = ['for (const id of ids) {', '  while (Date.now() < deadline) await check(id);', '}'].join(
      '\n',
    );
    expect(await reported('no-polling-loop', source, SUPPORT)).toEqual([2]);
  });
});

describe('test-hygiene/no-per-test-timeout', () => {
  test('refuses every per-test timeout form of Bun and Playwright', async () => {
    const source = [
      "test('a', () => {}, 120_000);",
      "it('b', async () => {}, LIMIT);",
      "describe('c', () => {}, 5_000);",
      "test.skip('d', () => {}, { timeout: 1 });",
      "test('e', { timeout: 10 }, () => {});",
      "test.each([1])('f %d', () => {}, 30_000);",
      "test.skipIf(ISOLATED)('g', async () => {}, 30_000);",
      'setDefaultTimeout(90_000);',
      'jest.setTimeout(90_000);',
      'test.setTimeout(60_000);',
      'test.slow();',
      'testInfo.setTimeout(5_000);',
      'test.info().setTimeout(5_000);',
      'test.describe.configure({ mode: "serial", timeout: 30_000 });',
    ].join('\n');
    expect(await reported('no-per-test-timeout', source, UNIT)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14,
    ]);
  });
});

describe('test-hygiene/no-fixed-time-limit', () => {
  test('refuses a wall-clock duration held below a fixed number, however the test writes it', async () => {
    const source = [
      'const start = performance.now();',
      'await save();',
      'const elapsed = performance.now() - start;',
      'expect(elapsed).toBeLessThan(250);',
      'expect(Date.now() - start, "save").toBeLessThanOrEqual(LIMIT_MS);',
      'expect(elapsed).not.toBeGreaterThan(250);',
      'expect(250).toBeGreaterThan(elapsed);',
      'expect(elapsed < 250).toBe(true);',
      'expect(elapsed >= 250).toBe(false);',
      'expect.soft(Bun.nanoseconds() - begun).toBeLessThan(1e9);',
      'if (elapsed > 250) throw new Error("slow");',
      'const took = await page.evaluate(() => performance.now() - window.started);',
      'expect(took).toBeLessThan(2_000);',
      'const deadline = Date.now() + 250;',
      'const limit = deadline;',
      'expect(Date.now()).toBeLessThan(limit);',
      'expect(started).toBeGreaterThan(Date.now() - 250);',
      'const { tookMs } = await page.evaluate(() => ({ tookMs: performance.now() - window.started, rows: 2 }));',
      'expect(tookMs).toBeLessThan(250);',
      'let bound = Date.now();',
      'bound = 0;',
      'expect(performance.now() - start).toBeLessThan(bound);',
      'expect(performance.now() - start).toBeLessThan(isCI ? 250 : Date.now());',
      'const measuredFrom = performance.now();',
      'expect(performance.now() - measuredFrom).toBeLessThan(isCI ? 250 : Date.now());',
      'const limits = { bound: isCI ? 250 : Date.now() };',
      'expect(performance.now() - measuredFrom).toBeLessThan(limits.bound);',
      'expect(Date.now()).toBeLessThan(start + 250);',
      'expect(Date.now() - 250).toBeLessThan(start);',
    ].join('\n');
    expect(await reported('no-fixed-time-limit', source)).toEqual([
      4, 5, 6, 7, 8, 9, 10, 11, 13, 16, 17, 19, 22, 23, 25, 27, 28, 29,
    ]);
  });

  test("a controlled clock covers only its own reads: the page's in a page function, Date after setSystemTime", async () => {
    const source = [
      "test('page clock', async ({ page }) => {",
      '  expect(await page.evaluate(() => performance.now() - window.opened)).toBeLessThan(250);',
      '  await page.clock.install();',
      '  const started = performance.now();',
      '  await page.clock.fastForward("11:00");',
      '  expect(performance.now() - started).toBeLessThan(250);',
      '  expect(await page.evaluate(() => Date.now() - window.opened)).toBeLessThan(120_000);',
      '});',
      "test('system time', () => {",
      '  setSystemTime(new Date("2026-03-02T08:00:00Z"));',
      '  const started = performance.now();',
      '  expect(performance.now() - started).toBeLessThan(250);',
      '  expect(Date.now() - opened).toBeLessThan(60_000);',
      '});',
    ].join('\n');
    expect(await reported('no-fixed-time-limit', source, CONTRACT)).toEqual([2, 6, 12]);
  });
});

describe('test-hygiene/no-retries', () => {
  test('refuses retries in a config, a describe block and a test option', async () => {
    expect(
      await reported(
        'no-retries',
        'export default { retries: process.env.CI ? 2 : 0 };',
        'playwright.config.ts',
      ),
    ).toEqual([1]);
    expect(
      await reported(
        'no-retries',
        'export default { retries: 0 };',
        'tests/ui-contracts/playwright.config.ts',
      ),
    ).toEqual([]);
    const source = [
      'test.describe.configure({ retries: 2 });',
      "test('a', async () => {}, { retry: 3 });",
      "test('b', async () => {}, { repeats: 20 });",
    ].join('\n');
    expect(await reported('no-retries', source, UNIT)).toEqual([1, 2, 3]);
    expect(await reported('no-retries', source, SPEC)).toEqual([1, 2, 3]);
  });

  test('refuses a repeat flag in a runner, and a test may name one as data', async () => {
    const source = [
      "const args = ['test', '--rerun-each', '3'];",
      "const more = ['--retries=2', `--repeat-each=${count}`, '--retry'];",
      "const fine = ['--timeout', '--workers=1', 'no--retries'];",
      "execFileSync('sh', ['-c', 'bun test --rerun-each 3']);",
    ].join('\n');
    expect(await reported('no-retries', source, 'scripts/run-unit-tests.ts')).toEqual([1, 2, 2, 2, 4]);
    expect(await reported('no-retries', source, 'lib/testing/runner/probe-runner.ts')).toEqual([
      1, 2, 2, 2, 4,
    ]);
    expect(await reported('no-retries', source, UNIT)).toEqual([]);
  });

  test('no package script, workflow or Bun config repeats or retries a test', () => {
    // ESLint reads none of these files, so this check owns them.
    const repeats = trackedFiles(repositoryRoot, 'package.json', 'bunfig.toml', '.github').flatMap((file) =>
      readFileSync(resolve(repositoryRoot, file), 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          /--(?:rerun-each|retries|retry|repeat-each)\b|^\s*(?:retry|rerunEach|retries)\s*=/.test(line)
            ? [`${file}:${index + 1}`]
            : [],
        ),
    );
    expect(repeats).toEqual([]);
  });
});

describe('test-hygiene/no-unpinned-clock', () => {
  test('refuses a wall-clock read in a unit test', async () => {
    const source = [
      'const now = Date.now();',
      'const today = new Date();',
      'const label = Date();',
      'const started = performance.now();',
      'const stale = new Date(Date.now() - 60_000);',
    ].join('\n');
    expect(await reported('no-unpinned-clock', source, UNIT)).toEqual([1, 2, 3, 4, 5]);
    expect(await reported('no-unpinned-clock', source, 'lib/probe/probe.test.tsx')).toHaveLength(5);
  });

  test('refuses an unpinned clock read in a browser spec', async () => {
    expect(await reported('no-unpinned-clock', 'const started = Date.now();', SPEC)).toEqual([1]);
  });
});

describe('test-hygiene/no-excluded-test', () => {
  const QUARANTINE = '// quarantine: werk-flow/werkflow-planning#35 the picker races its options';

  test('refuses a committed .only anywhere and a skip without a quarantine', async () => {
    const source = [
      "test.only('a', () => {});",
      "describe.only('b', () => {});",
      "test.describe.only('c', () => {});",
      "test.skip('d', () => {});",
      "it.skip('e', () => {});",
      "test.describe.skip('f', () => {});",
      "test.fixme('g', async () => {});",
      "test.todo('h');",
      "test('i', async () => { test.skip(); });",
      "test('j', async () => { test.info().skip(); });",
    ].join('\n');
    for (const file of [UNIT, SPEC, CONTRACT])
      expect(await reported('no-excluded-test', source, file), file).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  test('a quarantine with its issue and reason admits the skip on the next line', async () => {
    const source = [QUARANTINE, "test.skip('a', () => {});", "test.skipIf(ISOLATED)('b', () => {});"].join(
      '\n',
    );
    expect(await reported('no-excluded-test', source, UNIT)).toEqual([]);
    expect(await reported('no-excluded-test', source, SPEC)).toEqual([]);
  });

  test('refuses a quarantine without an issue or reason, and one that skips nothing', async () => {
    const source = [
      '// quarantine: the picker races its options',
      "test.skip('a', () => {});",
      '// quarantine: werk-flow/werkflow-planning#35',
      "test.skip('b', () => {});",
      QUARANTINE,
      '',
      "test.skip('c', () => {});",
      QUARANTINE,
      "test('d', () => {});",
    ].join('\n');
    expect(await reported('no-excluded-test', source, UNIT)).toEqual([2, 4, 5, 7, 8]);
  });

  test('refuses any quarantine in security, SQL and action-boundary tests', async () => {
    const source = [QUARANTINE, "test.skip('a', () => {});"].join('\n');
    for (const file of ['tests/audit/security/probe.spec.ts', 'lib/security/probe.test.ts'])
      expect(await reported('no-excluded-test', source, file), file).toEqual([2]);
    const fixtureRunner = [
      "const fixture = 'lib/testing/fixtures/widget-boundaries.ts';",
      QUARANTINE,
      "test.skip('runs the boundary fixture', () => {});",
    ].join('\n');
    expect(await reported('no-excluded-test', fixtureRunner, UNIT)).toEqual([3]);
  });

  test('no SQL test carries a quarantine', () => {
    // ESLint reads no SQL, so this check owns the refusal for supabase/tests/.
    const quarantined = trackedFiles(repositoryRoot, 'supabase/tests').filter((file) =>
      /quarantine:/i.test(readFileSync(resolve(repositoryRoot, file), 'utf8')),
    );
    expect(quarantined).toEqual([]);
  });
});

describe('quarantine list', () => {
  test('lists a quarantine comment with its issue and reason, never a quoted one', () => {
    const source = [
      '  // quarantine: werk-flow/werkflow-planning#35 a | b',
      "test.skip('a', () => {});",
      "const quoted = '// quarantine: werk-flow/werkflow-planning#36 only a string';",
    ].join('\n');
    const listed = quarantinesIn('lib/probe/probe.test.ts', source);
    expect(listed).toEqual([{ file: 'lib/probe/probe.test.ts', line: 1, issue: 35, reason: 'a | b' }]);
    expect(formatQuarantines(listed)).toContain(
      '| `lib/probe/probe.test.ts:1` | werk-flow/werkflow-planning#35 | a \\| b |',
    );
  });
});

describe('test-hygiene scope', () => {
  test('every test family carries the rules, and support modules keep their clock owner', async () => {
    const shared = [
      'no-wall-clock-wait',
      'no-polling-loop',
      'no-per-test-timeout',
      'no-retries',
      'no-excluded-test',
    ];
    for (const file of [
      UNIT,
      'lib/probe/probe.test.mjs',
      'packages/domain/src/probe.test.ts',
      'packages/domain/src/probe.test.tsx',
      'packages/domain/src/probe.test.mjs',
      SPEC,
      CONTRACT,
      'tests/audit/wave-1/probe.spec.ts',
      SUPPORT,
      'tests/golden/support/sessions.ts',
      'tests/canary/support/probe.ts',
    ]) {
      const rules = effectiveLintRules(await eslint.calculateConfigForFile(file));
      for (const rule of [...shared, 'no-fixed-time-limit'])
        expect(rules[`test-hygiene/${rule}`]?.[0], `${file} ${rule}`).toBe(2);
      expect(rules['test-hygiene/no-unpinned-clock']?.[0] === 2, file).toBe(/\.(?:test|spec)\./.test(file));
    }
    for (const file of [
      'scripts/run-unit-tests.ts',
      'playwright.audit.config.ts',
      'lib/testing/runner/probe-runner.ts',
    ]) {
      const rules = effectiveLintRules(await eslint.calculateConfigForFile(file));
      expect(rules['test-hygiene/no-retries'], file).toEqual([2, { flags: true }]);
    }
  });
});
