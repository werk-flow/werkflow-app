import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openedFixtures } from './opened-fixtures';

const directory = mkdtempSync(join(tmpdir(), 'werkflow-opened-fixtures-'));
afterAll(() => rmSync(directory, { recursive: true, force: true }));

const FIXTURES = ['calendar', 'calendar-day', 'calendar-day-view', 'offer-edit', 'offer-view', 'options'];
writeFileSync(
  join(directory, 'open-fixture.ts'),
  'export const openContractFixture = (name: string) => name;',
);
writeFileSync(
  join(directory, 'calendar-support.ts'),
  "import { openContractFixture } from './open-fixture'; export const openDay = () => openContractFixture('calendar-day');",
);

const OPENER = "import { openContractFixture } from './open-fixture';";
const opened = (source: string): string[] => {
  writeFileSync(join(directory, 'one.spec.ts'), source);
  return [...(openedFixtures(directory, FIXTURES, ['one.spec.ts']).get('one.spec.ts') ?? [])].sort();
};

test('a spec opens the fixtures it names, under any name of the opener', () => {
  expect(opened(`${OPENER} openContractFixture('options');`)).toEqual(['options']);
  expect(
    opened(
      "import { openContractFixture as show } from './open-fixture'; const name = 'options'; show(name);",
    ),
  ).toEqual(['options']);
});

test('a name put together at run time counts as every fixture it can become', () => {
  const both = ['offer-edit', 'offer-view'];
  expect(opened(`${OPENER} for (const view of views) openContractFixture(\`offer-\${view}\`);`)).toEqual(
    both,
  );
  expect(opened(`${OPENER} for (const view of views) openContractFixture('offer-' + view);`)).toEqual(both);
});

test('a text with no letter of its own, such as the name of a screenshot, names no fixture', () => {
  expect(
    opened(
      `${OPENER} openContractFixture('options'); testInfo.attach(\`\${phase}-\${width}-\${theme}\`, {});`,
    ),
  ).toEqual(['options']);
});

test('a support module counts when the directory is reached through a symlink', () => {
  opened("import { openDay } from './calendar-support'; openDay();");
  const elsewhere = mkdtempSync(join(tmpdir(), 'werkflow-opened-fixtures-link-'));
  try {
    symlinkSync(directory, join(elsewhere, 'link'));
    expect(openedFixtures(join(elsewhere, 'link'), FIXTURES, ['one.spec.ts'])).toEqual(
      new Map([['one.spec.ts', new Set(['calendar-day'])]]),
    );
  } finally {
    rmSync(elsewhere, { recursive: true, force: true });
  }
});

test('a name in a support module the spec runs counts for the spec', () => {
  expect(opened("import { openDay } from './calendar-support'; openDay();")).toEqual(['calendar-day']);
});

test('a spec that can open a fixture and names none gets all of them, and one that cannot gets none', () => {
  expect(opened(`${OPENER} openContractFixture(process.env.NAME ?? '');`)).toEqual(FIXTURES);
  expect(opened("console.log('no fixture here');")).toEqual([]);
});
