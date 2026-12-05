// Rule test: clock pins apply before a read, within the test or its setup, and to the process that reads it.
import { describe, expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

const eslint = createProbeLinter();
const unit = 'lib/probe/clock.test.ts';
const spec = 'tests/golden/probe.spec.ts';
const fixture = 'lib/testing/fixtures/probe-clock.ts';
const pin = "setSystemTime(new Date('2026-11-16T10:00:00.000Z'));";
const imports = "import { setSystemTime } from 'bun:test';";

async function clockLines(source: string, filePath = unit): Promise<number[]> {
  const [result] = await eslint.lintText(source, { filePath });
  expect(result?.messages.filter((message) => message.fatal)).toEqual([]);
  return (result?.messages ?? [])
    .filter((message) => message.ruleId === 'test-hygiene/no-unpinned-clock')
    .map((message) => message.line);
}

describe('test-hygiene/no-unpinned-clock scope', () => {
  test('keeps the vacation fixture offence as a failing case and accepts its clock pin', async () => {
    // Minimal source from the pre-fix vacation boundary fixture.
    const source = [
      "import { addLocalDays, getBusinessTodayIso } from '../../date-time/berlin';",
      'const requestStart = getBusinessTodayIso();',
    ];
    expect(await clockLines(source.join('\n'), fixture)).toEqual([2]);
    expect(await clockLines([imports, pin, ...source].join('\n'), fixture)).toEqual([]);
  });

  test('counts the business date read from its package as a clock read', async () => {
    for (const from of ['@werkflow/domain/berlin']) {
      const source = [
        `import { getBusinessTodayIso } from '${from}';`,
        'const today = getBusinessTodayIso();',
      ];
      expect(await clockLines(source.join('\n'), fixture)).toEqual([2]);
      expect(await clockLines([imports, pin, ...source].join('\n'), fixture)).toEqual([]);
    }
  });

  test('refuses direct reads across unit, package, browser and spawned-fixture paths', async () => {
    for (const file of [unit, 'packages/contracts/src/probe.test.ts', spec, fixture]) {
      expect(await clockLines('new Date(); Date.now();', file)).toEqual([1, 1]);
    }
  });

  test('accepts a preceding pin, an imported alias and a constant instant', async () => {
    expect(await clockLines(`${imports}\n${pin}\nnew Date(); Date.now();`)).toEqual([]);
    expect(
      await clockLines(
        [
          "import { setSystemTime as pinClock } from 'bun:test';",
          "const NOW = new Date('2026-11-16T10:00:00Z');",
          'pinClock(NOW); Date.now();',
        ].join('\n'),
      ),
    ).toEqual([]);
  });

  test('a later pin, reset, sibling test or conditional pin gives no permission', async () => {
    const source = [
      imports,
      'Date.now();',
      pin,
      'setSystemTime(); Date.now();',
      `test('pinned', () => { ${pin} Date.now(); });`,
      "test('unpinned', () => { Date.now(); });",
      `test('conditional', () => { if (enabled) { ${pin} } Date.now(); });`,
    ].join('\n');
    expect(await clockLines(source)).toEqual([2, 4, 6, 7]);
    expect(await clockLines(`${imports}\n${pin}\nif (enabled) setSystemTime();\nDate.now();`)).toEqual([4]);
  });

  test('only an actual constant pin qualifies, not a clock read or unrelated setter', async () => {
    expect(await clockLines(`${imports}\nsetSystemTime(new Date());\nDate.now();`)).toEqual([2, 3]);
    expect(await clockLines('function setSystemTime(value) {}\nsetSystemTime(1000);\nDate.now();')).toEqual([
      3,
    ]);
    expect(await clockLines(`${imports}\n${pin}\nperformance.now();`)).toEqual([3]);
    expect(await clockLines('const elapsed = performance.now();', spec)).toEqual([]);
  });

  test('setup pins apply to their tests but a sibling describe and teardown do not pin a test', async () => {
    expect(
      await clockLines(
        [
          imports,
          'describe("pinned", () => {',
          `beforeEach(() => { ${pin} });`,
          'afterEach(() => setSystemTime());',
          'test("reads", () => Date.now());',
          '});',
          'test("outside", () => Date.now());',
        ].join('\n'),
      ),
    ).toEqual([7]);
    expect(
      await clockLines(`${imports}\nafterEach(() => { ${pin} });\ntest('reads', () => Date.now());`),
    ).toEqual([3]);
    expect(
      await clockLines(`${imports}\nbeforeAll(() => ${pin.slice(0, -1)});\ntest('reads', () => Date.now());`),
    ).toEqual([]);
    expect(await clockLines(`${imports}\nbeforeAll(() => { ${pin} });\nDate.now();`)).toEqual([3]);
  });

  test('page pins allow only reads on that page, and process pins allow no page reads', async () => {
    const source = [
      imports,
      pin,
      'test("clocks", async ({ page }) => {',
      'Date.now();',
      'await page.evaluate(() => Date.now());',
      "await page.clock.install({ time: new Date('2026-11-16T10:00:00Z') });",
      'await page.evaluate(() => new Date());',
      'await other.evaluate(() => Date.now());',
      '});',
    ].join('\n');
    expect(await clockLines(source, spec)).toEqual([5, 8]);
    expect(
      await clockLines("await page.clock.setFixedTime(new Date('2026-11-16'));\nDate.now();", spec),
    ).toEqual([2]);
  });

  test('business-date fixtures and explicit dates need no clock read', async () => {
    expect(
      await clockLines(
        [
          'test("date", async ({ businessDate }) => {',
          'const day = berlinDateAtOffset(2);',
          'const at = new Date(`${businessDate}T10:00:00Z`);',
          '});',
        ].join('\n'),
        spec,
      ),
    ).toEqual([]);
    expect(await clockLines('test("date", async ({ businessDate }) => Date.now());', spec)).toEqual([1]);
  });

  test('suite setup runs before per-test setup, including hooks declared after a test', async () => {
    expect(
      await clockLines(
        [
          imports,
          'beforeEach(() => setSystemTime());',
          'beforeAll(() => setSystemTime(0));',
          'test("reads", () => Date.now());',
        ].join('\n'),
      ),
    ).toEqual([4]);
    expect(
      await clockLines(
        [
          imports,
          'beforeAll(() => setSystemTime(0));',
          'test("reads", () => Date.now());',
          'beforeEach(() => setSystemTime());',
        ].join('\n'),
      ),
    ).toEqual([3]);
    expect(
      await clockLines(
        [
          imports,
          'describe("outer", () => {',
          'beforeEach(() => setSystemTime());',
          'describe("inner", () => {',
          'beforeAll(() => setSystemTime(0));',
          'test("reads", () => Date.now());',
          '}); });',
        ].join('\n'),
      ),
    ).toEqual([6]);
    expect(
      await clockLines(
        [imports, 'test("reads", () => Date.now());', 'beforeEach(() => setSystemTime(0));'].join('\n'),
      ),
    ).toEqual([]);
  });

  test('page receiver bindings cannot collide with the process or a shadowed page', async () => {
    expect(
      await clockLines(
        [
          'test("clock", async ({ page: process }) => {',
          'await process.clock.setFixedTime(0);',
          'Date.now();',
          '});',
        ].join('\n'),
        spec,
      ),
    ).toEqual([3]);
    expect(
      await clockLines(
        [
          'test("clock", async ({ page, browser }) => {',
          'await page.clock.setFixedTime(0);',
          'await page.evaluate(() => Date.now());',
          '{',
          'const page = await browser.newPage();',
          'await page.evaluate(() => Date.now());',
          '}',
          '});',
        ].join('\n'),
        spec,
      ),
    ).toEqual([6]);
  });

  test('standard global qualifiers cannot hide a direct clock read', async () => {
    expect(
      await clockLines('page.evaluate(() => [window.Date.now(), new globalThis.Date(), self.Date()]);', spec),
    ).toEqual([1, 1, 1]);
    expect(await clockLines('global.Date.now(); new globalThis.Date(); window["Date"]["now"]();')).toEqual([
      1, 1, 1,
    ]);
    expect(await clockLines(`${imports}\n${pin}\nglobalThis.Date.now();`)).toEqual([]);
  });

  test('an awaited fixed pauseAt pins its page, but an unfinished install does not', async () => {
    expect(
      await clockLines(
        [
          'test("clock", async ({ page }) => {',
          'await page.clock.install();',
          "await page.clock.pauseAt(new Date('2100-01-01T10:00:00Z'));",
          'await page.evaluate(() => Date.now());',
          '});',
        ].join('\n'),
        spec,
      ),
    ).toEqual([]);
    expect(
      await clockLines(
        [
          'test("clock", async ({ page }) => {',
          'page.clock.install({ time: 0 });',
          'await page.evaluate(() => Date.now());',
          '});',
        ].join('\n'),
        spec,
      ),
    ).toEqual([3]);
  });

  test('nested describe registration finishes before an outer or sibling reset', async () => {
    expect(
      await clockLines(
        [
          imports,
          'describe("outer", () => {',
          'describe("inner", () => {',
          'setSystemTime(0);',
          'test("reads", () => Date.now());',
          '});',
          'setSystemTime();',
          '});',
        ].join('\n'),
      ),
    ).toEqual([5]);
    expect(
      await clockLines(
        [
          imports,
          'describe("first", () => {',
          'setSystemTime(0);',
          'test("reads", () => Date.now());',
          '});',
          'describe("second", () => { setSystemTime(); });',
        ].join('\n'),
      ),
    ).toEqual([4]);
  });

  test('process pins reject invalid Dates and raw strings, while page pins accept valid date strings', async () => {
    expect(
      await clockLines(
        [imports, 'setSystemTime(0);', 'setSystemTime(new Date("invalid"));', 'Date.now();'].join('\n'),
      ),
    ).toEqual([4]);
    expect(
      await clockLines(
        `${imports}\nsetSystemTime("2026-11-16T10:00:00Z");\nDate.now();`,
        'lib/probe/clock.test.mjs',
      ),
    ).toEqual([3]);
    expect(await clockLines(`${imports}\nsetSystemTime(new Date(1e99));\nDate.now();`)).toEqual([3]);
    expect(
      await clockLines(
        'test("date", async ({ page }) => { await page.clock.setFixedTime("2026-11-16T10:00:00Z"); await page.evaluate(() => Date.now()); });',
        spec,
      ),
    ).toEqual([]);
  });

  test('the duration rule exempts pinned Date reads with every standard global qualifier', async () => {
    for (const clock of ['Date', 'globalThis.Date', 'window.Date', 'self.Date', 'global.Date']) {
      const [result] = await eslint.lintText(
        `${imports}\nsetSystemTime(0);\nexpect(${clock}.now() - 0).toBeLessThan(250);`,
        { filePath: unit },
      );
      expect(
        result?.messages.filter((message) => message.ruleId === 'test-hygiene/no-fixed-time-limit'),
      ).toEqual([]);
    }
  });

  test('expression-bodied registrations and module reads preserve registration order', async () => {
    expect(
      await clockLines(
        [
          imports,
          'setSystemTime(0);',
          'describe("reset", () => setSystemTime());',
          'test("reads", () => Date.now());',
        ].join('\n'),
      ),
    ).toEqual([4]);
    expect(
      await clockLines(
        [imports, 'setSystemTime(0);', 'describe("reset", () => { setSystemTime(); });', 'Date.now();'].join(
          '\n',
        ),
      ),
    ).toEqual([4]);
  });

  test('constant resolution allows repeated arguments but refuses destructured and cyclic bindings', async () => {
    expect(
      await clockLines(
        [imports, 'const day = 1;', 'setSystemTime(new Date(2026, day, day));', 'Date.now();'].join('\n'),
      ),
    ).toEqual([]);
    expect(
      await clockLines(
        [imports, 'const { missing } = 42;', 'setSystemTime(missing);', 'Date.now();'].join('\n'),
        'lib/probe/clock.test.mjs',
      ),
    ).toEqual([4]);
    expect(
      await clockLines(
        `${imports}\nconst first = second; const second = first;\nsetSystemTime(first);\nDate.now();`,
      ),
    ).toEqual([4]);
  });
});
