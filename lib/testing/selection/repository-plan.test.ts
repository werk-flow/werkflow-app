// The planner reads what the contract specs load from the tree, whatever a change left there (repository-plan.ts).
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareRepositoryPlan } from './repository-plan';

const REPOSITORY = join(import.meta.dir, '../../..');
const [CLOCK, STOCK] = ['tests/ui-contracts/clock.spec.ts', 'tests/ui-contracts/stock.spec.ts'];
const FONT = 'public/font.woff2';
const COUNT = 'lib/testing/count-stock.ts';

let root = '';
const write = (file: string, text: string): void => {
  mkdirSync(join(root, file, '..'), { recursive: true });
  writeFileSync(join(root, file), text);
};
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'repository-plan-'));
  for (const own of ['.github', 'lib', 'node_modules', 'scripts', 'package.json'])
    symlinkSync(join(REPOSITORY, own), join(root, own));
  write('packages/kept/package.json', '{ "name": "@werkflow/kept", "main": "index.ts" }');
  write('app/globals.css', "@import 'tailwindcss' source(none);\n");
  symlinkSync(join(REPOSITORY, 'app/(app)'), join(root, 'app/(app)'));
  write(FONT, '');
  write(CLOCK, `import { readFileSync } from 'node:fs';\nreadFileSync('${FONT}');\n`);
  write(STOCK, `export const stock = 1;\n`);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const planner = () =>
  prepareRepositoryPlan(
    root,
    [CLOCK, STOCK].map((file, index) => ({
      id: index ? 'ui:contracts:stock' : 'ui:contracts:clock',
      kind: 'ui',
      files: [file],
      scopes: ['*'],
      isolation: 'process',
      timing: { requireFreshness: false, requireReadiness: false, exclusive: false },
    })),
    [CLOCK, STOCK, FONT, 'packages/kept/package.json'],
  );

test('a change that deletes a package manifest starts no area and leaves the specs readable', async () => {
  const { fast } = (await planner())({ files: ['packages/old/package.json'] });
  expect(fast.components).toEqual([]);
  expect(fast.wholeAreas).toBeUndefined();
});

test('a spec still loads a file the change deleted, and one it starts', async () => {
  rmSync(join(root, FONT));
  write(STOCK, `Bun.spawnSync(['bun', '${COUNT}']);\n`);
  const plan = await planner();
  expect(plan({ files: [FONT] }).fast.components).toEqual(['ui:contracts:clock']);
  const { fast } = plan({ files: [COUNT] });
  expect(fast.components).toEqual(['ui:contracts:stock']);
  expect(fast.wholeAreas).toBeUndefined();
});

test('a spec that does not parse runs every area whole, covers nothing and is named once', async () => {
  write(CLOCK, 'const = ;\n');
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const { fast, wholeAreas } = (await planner())({ files: ['lib/clock.ts'] });
    expect(fast.components).toEqual(['ui:contracts:clock', 'ui:contracts:stock']);
    expect([...fast.pathSelections]).toEqual([]);
    expect(wholeAreas).toContain('could not be read');
    expect(warn).toHaveBeenCalledTimes(1);
  } finally {
    warn.mockRestore();
  }
});
