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

  test('standard global qualifiers cannot hide a direct clock read', async () => {
    expect(
      await clockLines('page.evaluate(() => [window.Date.now(), new globalThis.Date(), self.Date()]);', spec),
    ).toEqual([1, 1, 1]);
    expect(await clockLines('global.Date.now(); new globalThis.Date(); window["Date"]["now"]();')).toEqual([
      1, 1, 1,
    ]);
    expect(await clockLines(`${imports}\n${pin}\nglobalThis.Date.now();`)).toEqual([]);
  });
});
