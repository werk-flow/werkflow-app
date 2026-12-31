// A change runs the component specs whose fixture, spec, support or styles it alters, and no other
// (contract-comparison.ts). Each case bundles two small trees as tests/ui-contracts/bundle.ts does.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { affectedContracts, type ContractBuild } from './contract-comparison';

const CONTRACTS = 'tests/ui-contracts';
const spec = (fixture: string, more = ''): string =>
  `import { openContractFixture } from './open-fixture';\n${more}\nopenContractFixture(page, '${fixture}', process.env.WERKFLOW_UI_CONTRACT_CSS);\n`;

const BASE: Readonly<Record<string, string>> = {
  [`${CONTRACTS}/fixtures/work.tsx`]: `import { Board } from '../../../components/board';\ndeclare const show: (value: unknown) => void;\nshow(Board());\n`,
  [`${CONTRACTS}/fixtures/sales.tsx`]: `import { Offer } from '../../../components/offer';\ndeclare const show: (value: unknown) => void;\nshow(Offer());\n`,
  [`${CONTRACTS}/save-stand-in.ts`]: 'export const save = () => "stood in";\n',
  [`${CONTRACTS}/read-stand-in.ts`]: 'export const answers = ["read"];\n',
  [`${CONTRACTS}/other-stand-in.ts`]: 'export const save = () => "other";\n',
  [`${CONTRACTS}/open-fixture.ts`]: 'export const openContractFixture = (...input: unknown[]) => input;\n',
  [`${CONTRACTS}/sales-data.json`]: '{ "total": 1 }\n',
  [`${CONTRACTS}/work.spec.ts`]: spec('work'),
  [`${CONTRACTS}/sales.spec.ts`]: spec('sales', "readFileSync('tests/ui-contracts/sales-data.json');"),
  'components/button.tsx': `export const button = (label: string) => ['rounded', label];\n`,
  'components/board.tsx': `import { button } from './button';\nimport { save } from './save';\nexport const Board = () => [button('bg-board'), save()];\n`,
  'components/offer.tsx': `import { button } from './button';\nexport const Offer = () => button('bg-offer');\n`,
  'components/save.ts': 'export const save = () => fetch("/save");\n',
  'components/unused.ts': 'export const unused = 1;\n',
};
const CSS =
  ':root { --board: red; --offer: blue; } .rounded { border-radius: 4px } .bg-board { color: var(--board) } .bg-offer { color: var(--offer) }';

const OWN_RULE = `${CSS} .bg-own { color: green }`;

type Tree = {
  files?: Record<string, string | Uint8Array | null>;
  css?: string;
  standIn?: string;
  /** The file under node_modules that an import of `dialog` leads to. */
  dialog?: string;
};

let folder = '';
let baseBuild: ContractBuild;
beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'contract-comparison-'));
  baseBuild = await buildTree({});
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** Writes and bundles the base tree with `change` applied; `standIn` replaces components/save.ts. */
async function buildTree(change: Tree): Promise<ContractBuild> {
  const root = mkdtempSync(join(folder, 'tree-'));
  const files = Object.entries({ ...BASE, ...change.files }).filter(
    (entry): entry is [string, string | Uint8Array] => entry[1] !== null,
  );
  for (const [file, text] of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  const cwd = process.cwd();
  process.chdir(root);
  try {
    const { metafile } = await Bun.build({
      entrypoints: files
        .map(([file]) => file)
        .filter((file) => file.startsWith(`${CONTRACTS}/fixtures/`))
        .map((file) => join(root, file)),
      format: 'esm',
      splitting: true,
      metafile: true,
      plugins: [
        {
          name: 'stand-in',
          setup: (builder) => {
            builder.onResolve({ filter: /^\.\/save$/ }, () => ({
              path: join(root, CONTRACTS, change.standIn ?? 'save-stand-in.ts'),
            }));
            builder.onResolve({ filter: /^dialog$/ }, () => ({
              path: join(root, 'node_modules', change.dialog ?? 'dialog/static.js'),
            }));
            // As the runner adds the stand-in of a background read: by its absolute path.
            builder.onLoad({ filter: /components.board\.tsx$/ }, async ({ path }) => ({
              contents: `${await Bun.file(path).text()}import ${JSON.stringify(join(root, CONTRACTS, 'read-stand-in.ts'))};\n`,
              loader: 'tsx',
            }));
          },
        },
      ],
    });
    return {
      root,
      paths: files.map(([file]) => file).filter((file) => !file.startsWith('node_modules/')),
      metafile,
      css: change.css ?? CSS,
      scanned: ['rounded', 'bg-board', 'bg-offer', 'bg-own'],
    };
  } finally {
    process.chdir(cwd);
  }
}

/** The affected specs by short name. */
const names = (specs: ReadonlyMap<string, string>): string[] =>
  [...specs.keys()].map((name) => name.slice(CONTRACTS.length + 1, -'.spec.ts'.length)).toSorted();
const affected = async (change: Tree): Promise<string[]> =>
  names(affectedContracts(baseBuild, await buildTree(change)));
const edited = (file: string, from: string, to: string): Tree => {
  const text = BASE[file];
  if (!text?.includes(from)) throw new Error(`${file} no longer holds ${from}.`);
  return { files: { [file]: text.replace(from, to) } };
};

test('the same tree affects no spec, nor does an edit to types, comments or a file no fixture bundles', async () => {
  expect(await affected({})).toEqual([]);
  expect(await affected(edited('components/button.tsx', 'label: string', 'label: "a" | string'))).toEqual([]);
  expect(await affected(edited('components/offer.tsx', 'import', '// Why.\nimport'))).toEqual([]);
  expect(await affected(edited('components/unused.ts', '1', '2'))).toEqual([]);
});

test('a shared primitive affects every spec that shows it, and a component of one fixture that one', async () => {
  expect(await affected(edited('components/button.tsx', 'rounded', 'square'))).toEqual(['sales', 'work']);
  expect(await affected(edited('components/offer.tsx', "'bg-offer'", "'plain'"))).toEqual(['sales']);
});

test('a stand-in and the rule that names it affect the specs that reach the module it replaces', async () => {
  expect(await affected(edited(`${CONTRACTS}/save-stand-in.ts`, 'stood in', 'new'))).toEqual(['work']);
  expect(await affected({ standIn: 'other-stand-in.ts' })).toEqual(['work']);
  expect(await affected(edited(`${CONTRACTS}/read-stand-in.ts`, 'read', 'other'))).toEqual(['work']);
  // The replaced module itself is in no bundle.
  expect(await affected(edited('components/save.ts', '/save', '/other'))).toEqual([]);
});

test('a fixture affects its own specs, its removal and a class it spells itself included', async () => {
  const sales = `${CONTRACTS}/fixtures/sales.tsx`;
  expect(await affected(edited(sales, 'Offer()', 'Offer(1)'))).toEqual(['sales']);
  expect(await affected({ files: { [sales]: null } })).toEqual(['sales']);
  const own = edited(sales, 'Offer()', 'Offer("bg-own")');
  const [before, after] = [await buildTree(own), await buildTree({ ...own, css: OWN_RULE })];
  expect(names(affectedContracts(before, after))).toEqual(['sales']);
});

test('a token or a rule affects the specs whose page can show it', async () => {
  expect(await affected({ css: CSS.replace('--board: red', '--board: green') })).toEqual(['work']);
  expect(await affected({ css: CSS.replace('var(--offer)', 'black') })).toEqual(['sales']);
  expect(await affected({ css: CSS.replace('4px', '5px') })).toEqual(['sales', 'work']);
});

test('a spec, its data and a data file it lost affect that spec', async () => {
  expect(await affected({ files: { [`${CONTRACTS}/work.spec.ts`]: spec('work', 'first();') } })).toEqual([
    'work',
  ]);
  const data = `${CONTRACTS}/sales-data.json`;
  expect(await affected(edited(data, '1', '2'))).toEqual(['sales']);
  expect(await affected({ files: { [data]: null } })).toEqual(['sales']);
  expect(await affected({ files: { [`${CONTRACTS}/new.spec.ts`]: spec('work') } })).toEqual(['new']);
});

test('a file a spec reads counts with every byte, and a folder with every file in it', async () => {
  const reads = (more: string): Record<string, string> => ({
    'components/offer.png': '\u0001',
    'public/one.txt': 'one',
    [`${CONTRACTS}/sales.spec.ts`]: spec('sales', `import { readFileSync } from 'node:fs';\n${more}`),
  });
  const between = async (more: string, change: Record<string, string | Uint8Array>): Promise<string[]> =>
    names(
      affectedContracts(
        await buildTree({ files: reads(more) }),
        await buildTree({ files: { ...reads(more), ...change } }),
      ),
    );
  const comment = { 'components/unused.ts': '// Why.\nexport const unused = 1;\n' };
  expect(await between("readFileSync('components/unused.ts');", comment)).toEqual(['sales']);
  expect(await between('', comment)).toEqual([]);
  // Two bytes that are no text, so both read as the same replacement character.
  const png = (byte: number) => ({ 'components/offer.png': new Uint8Array([byte]) });
  const picture = "readFileSync('../../components/offer.png');";
  const [one, two] = [
    await buildTree({ files: { ...reads(picture), ...png(0x89) } }),
    await buildTree({ files: { ...reads(picture), ...png(0x8a) } }),
  ];
  expect(names(affectedContracts(one, two))).toEqual(['sales']);
  expect(await between('readFileSync(`public/${name}`);', { 'public/one.txt': 'two' })).toEqual(['sales']);
  expect(await between("readFileSync('public');", { 'public/two.txt': 'new' })).toEqual(['sales']);
});

test('a font a spec serves by a path the run completes counts, and so does one it deletes', async () => {
  const files = {
    'fonts/heading.woff2': 'heading',
    'fonts/text.woff2': 'text',
    [`${CONTRACTS}/sales.spec.ts`]: spec(
      'sales',
      `import { resolve } from 'node:path';
for (const file of served)
  await page.route(\`**/\${file}\`, (route) =>
    route.fulfill({ path: resolve(__dirname, '../../fonts', file), contentType: 'font/woff2' }));`,
    ),
  };
  const base = await buildTree({ files });
  const swapped = await buildTree({ files: { ...files, 'fonts/text.woff2': 'heading' } });
  expect(names(affectedContracts(base, swapped))).toEqual(['sales']);
  const lost = await buildTree({ files: { ...files, 'fonts/text.woff2': null } });
  expect(names(affectedContracts(base, lost))).toEqual(['sales']);
});

test('a spec that loads a path only its run knows always runs, and one that writes there does not', async () => {
  const using = (call: string): Tree => ({
    files: {
      [`${CONTRACTS}/sales.spec.ts`]: spec(
        'sales',
        `import { readFileSync, writeFileSync } from 'node:fs';\n${call}`,
      ),
    },
  });
  const always = async (tree: Tree): Promise<string[]> =>
    names(affectedContracts(await buildTree(tree), await buildTree(tree)));
  expect(await always(using('readFileSync(file);'))).toEqual(['sales']);
  expect(await always(using("writeFileSync(file, '');"))).toEqual([]);
});

test('a rule that leads an import to another file of an installed package affects its specs', async () => {
  const files = {
    ...edited('components/offer.tsx', 'import', "import { open } from 'dialog';\nopen();\nimport").files,
    'node_modules/dialog/static.js': 'export const open = () => "static";\n',
    'node_modules/dialog/lazy.js': 'export const open = () => "lazy";\n',
  };
  const base = await buildTree({ files });
  expect(names(affectedContracts(base, await buildTree({ files })))).toEqual([]);
  expect(names(affectedContracts(base, await buildTree({ files, dialog: 'dialog/lazy.js' })))).toEqual([
    'sales',
  ]);
});

test('a module a fixture loads lazily counts with what it imports', async () => {
  const files = {
    ...edited('components/offer.tsx', 'export', "export const more = () => import('./more');\nexport").files,
    [`${CONTRACTS}/fixtures/sales.tsx`]: `import { Offer, more } from '../../../components/offer';\ndocument.title = String([Offer(), more()]);\n`,
    'components/more.tsx': `export { text } from './more-text';\n`,
    'components/more-text.ts': `export const text = 'one';\n`,
  };
  const changed = { ...files, 'components/more-text.ts': `export const text = 'two';\n` };
  expect(names(affectedContracts(await buildTree({ files }), await buildTree({ files: changed })))).toEqual([
    'sales',
  ]);
});

test('a module a spec runs by its path counts with what that module imports', async () => {
  const files = {
    'scripts/render.ts': "import { unused } from '../components/unused';\nconsole.log(unused);\n",
    [`${CONTRACTS}/work.spec.ts`]: spec('work', "spawnSync('bun', ['scripts/render.ts']);"),
  };
  const changed = { ...files, 'components/unused.ts': 'export const unused = 2;\n' };
  expect(names(affectedContracts(await buildTree({ files }), await buildTree({ files: changed })))).toEqual([
    'work',
  ]);
});

test('an import that leads to another module affects its specs, however the change moves it', async () => {
  // Another export under the same local name.
  const offer = 'components/offer.tsx';
  const two = `export const button = (label: string) => [label];\nexport const plain = button;\n`;
  const files = { 'components/button.tsx': two };
  const plain = { ...files, [offer]: (BASE[offer] ?? '').replace('{ button }', '{ plain as button }') };
  expect(names(affectedContracts(await buildTree({ files }), await buildTree({ files: plain })))).toEqual([
    'sales',
  ]);
  // A support file that goes, so the unchanged import resolves to the next one.
  const work = `${CONTRACTS}/work.spec.ts`;
  const support = {
    [work]: spec('work', "import './support';"),
    [`${CONTRACTS}/support.ts`]: 'export const value = 1;\n',
    [`${CONTRACTS}/support.tsx`]: 'export const value = 2;\n',
  };
  expect(
    names(
      affectedContracts(
        await buildTree({ files: support }),
        await buildTree({ files: { ...support, [`${CONTRACTS}/support.ts`]: null } }),
      ),
    ),
  ).toEqual(['work']);
});

test('a module that acts when it loads affects the specs whose fixture bundles it, and no other', async () => {
  const acting = edited('components/offer.tsx', 'export const', 'document.title = "Offer";\nexport const');
  expect(await affected(acting)).toEqual(['sales']);
});

test('a spec runs when its imports do not resolve, or when it opens a fixture under no name of its own', async () => {
  const work = `${CONTRACTS}/work.spec.ts`;
  expect(await affected({ files: { [work]: `import './gone';\n${spec('work')}` } })).toEqual(['work']);
  const unnamed = {
    [work]: "import { openContractFixture } from './open-fixture';\nopenContractFixture(page, name);",
  };
  const base = await buildTree({ files: unnamed });
  const head = await buildTree({
    files: { ...unnamed, ...edited('components/offer.tsx', 'bg-', '').files },
  });
  expect(names(affectedContracts(base, head))).toEqual(['sales', 'work']);
});
