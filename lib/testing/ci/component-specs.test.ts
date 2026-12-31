// The Plan job compares the contract builds of its base and its checkout (scripts/ci/component-specs.ts).
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { affectedComponentSpecs } from '../../../scripts/ci/component-specs';
import { git } from '../fixtures/ci-job-repository';

let folder = '';
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'component-specs-'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const OPENER = 'export const openContractFixture = (...input: unknown[]) => input;\n';
/** Bundles the tree it stands in, as tests/ui-contracts/bundle.ts does, with the tree's workspace package. */
const BUNDLE = `
import { join } from 'node:path';
const [, , output] = process.argv;
const { metafile } = await Bun.build({
  entrypoints: ['label', 'plain'].map((name) => \`tests/ui-contracts/fixtures/\${name}.tsx\`),
  metafile: true,
});
await Bun.write(join(output, 'metafile.json'), JSON.stringify(metafile));
await Bun.write(join(output, 'app.css'), '');
await Bun.write(join(output, 'scanned.json'), '[]');
`;

/** A repository with one contract that shows a workspace package, and its first commit. */
function createRepository(): { root: string; base: string; write: (file: string, text: string) => void } {
  const root = join(folder, 'repository');
  const write = (file: string, text: string): void => {
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  write('.gitignore', 'node_modules\n');
  write('packages/label/package.json', '{ "name": "@werkflow/label", "main": "index.ts" }');
  write('packages/label/index.ts', 'export const label = "one";\n');
  write(
    'tests/ui-contracts/bundle.ts',
    `${BUNDLE}await Bun.write(${JSON.stringify(join(folder, 'built'))}, '');\n`,
  );
  write('tests/ui-contracts/open-fixture.ts', OPENER);
  write(
    'tests/ui-contracts/fixtures/label.tsx',
    `import { label } from '@werkflow/label';\ndocument.title = label;\n`,
  );
  write('tests/ui-contracts/fixtures/plain.tsx', `document.title = 'plain';\n`);
  for (const name of ['label', 'plain'])
    write(
      `tests/ui-contracts/${name}.spec.ts`,
      `import { openContractFixture } from './open-fixture';\nopenContractFixture(page, '${name}');\n`,
    );
  mkdirSync(join(root, 'node_modules/@werkflow'), { recursive: true });
  symlinkSync('../../packages/label', join(root, 'node_modules/@werkflow/label'));
  git(root, 'init', '--quiet');
  git(root, 'add', '--all');
  git(root, 'commit', '--quiet', '--message', 'base');
  return { root, base: git(root, 'rev-parse', 'HEAD'), write };
}

test('the base builds with its own workspace packages, beside an untouched checkout', async () => {
  const { root, base, write } = createRepository();
  write('packages/label/index.ts', 'export const label = "two";\n');
  git(root, 'add', '--all');
  git(root, 'commit', '--quiet', '--message', 'change');
  expect(await affectedComponentSpecs(root, base)).toEqual(
    new Map([['tests/ui-contracts/label.spec.ts', 'packages/label/index.ts']]),
  );
  expect(await affectedComponentSpecs(root, 'HEAD')).toEqual(new Map());
  expect(git(root, 'status', '--porcelain')).toBe('');
});

test('a base or a change that does not build answers nothing, so its areas run whole', async () => {
  const { root, base, write } = createRepository();
  expect(await affectedComponentSpecs(root, 'f'.repeat(40))).toBeUndefined();
  write('tests/ui-contracts/fixtures/plain.tsx', `import './gone';\n`);
  expect(await affectedComponentSpecs(root, base)).toBeUndefined();
  // The base's build had ended too, so it writes nothing into a folder that is already removed.
  expect(existsSync(join(folder, 'built'))).toBe(true);
});

test('a temporary folder that cannot be made answers nothing, so its areas run whole', async () => {
  const { root, base } = createRepository();
  const [temporary, warned] = [process.env.TMPDIR, spyOn(console, 'warn').mockImplementation(() => {})];
  try {
    process.env.TMPDIR = join(folder, 'gone');
    expect(await affectedComponentSpecs(root, base)).toBeUndefined();
    expect(warned).toHaveBeenCalledTimes(1);
  } finally {
    if (temporary === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = temporary;
    warned.mockRestore();
  }
});
