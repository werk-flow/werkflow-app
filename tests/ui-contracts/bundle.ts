import { readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { Glob, type BunPlugin } from 'bun';
import { transformAsync } from '@babel/core';
import { compile } from '@tailwindcss/node';
import { Scanner } from '@tailwindcss/oxide';
import { REACT_COMPILER_OPTIONS } from '@/lib/react-compiler';
import { CONTRACT_BUNDLE_MINIFY } from '@/lib/testing/contract-bundle-minify';
import { contractReplacements } from './replacements';
import { CONTRACT_SUPABASE_PUBLISHABLE_KEY, CONTRACT_SUPABASE_URL } from './supabase-contract-env';

const repository = resolve(import.meta.dir, '../..');
const APP_SOURCE = new RegExp(`^${repository}/(?:app|components|hooks|lib)/.*\\.tsx?$`);

/** The stand-in that answers each background read: the module whose `answerReads` names the kind. */
async function readOwners(): Promise<Map<string, string>> {
  const owners = new Map<string, string>();
  for await (const name of new Glob('*boundaries.{ts,tsx}').scan(import.meta.dir)) {
    const path = join(import.meta.dir, name);
    const block = /^answerReads\(\{$([\s\S]*?)^\}\);$/m.exec(await readFile(path, 'utf8'))?.[1] ?? '';
    for (const [, kind] of block.matchAll(/^ {2}'([a-z-]+)':/gm)) {
      if (!kind) continue;
      const other = owners.get(kind);
      if (other) throw new Error(`Two stand-ins answer the read ${kind}: ${other} and ${path}.`);
      owners.set(kind, path);
    }
  }
  return owners;
}

const appSource: BunPlugin = {
  name: 'app-source',
  async setup(builder) {
    const owners = await readOwners();
    /** The app's file with the stand-ins of the reads it names, so they are in each bundle that can ask. */
    const answered = (source: string): string => {
      const needed = [...owners].filter(([kind]) => source.includes(`'${kind}'`)).map(([, path]) => path);
      return [source, ...new Set(needed)].reduce((text, path) => `${text}\nimport ${JSON.stringify(path)};`);
    };
    // The clock's outbox, as a file the network can fail to deliver (clock-outbox-boundaries.ts).
    builder.onLoad({ filter: /[/\\]components[/\\]clock-outbox-state\.ts$/ }, async (args) => {
      const [before, after, ...more] = (await readFile(args.path, 'utf8')).split(
        "await import('@/components/clock-unsent-events')",
      );
      if (before === undefined || after === undefined || more.length)
        throw new Error(`${args.path} no longer loads the outbox's code in one place.`);
      const loader = JSON.stringify(join(import.meta.dir, 'clock-outbox-boundaries.ts'));
      return {
        contents: `import { loadContractOutbox } from ${loader};${before}await loadContractOutbox()${after}`,
        loader: 'ts',
      };
    });
    builder.onLoad({ filter: APP_SOURCE }, async (args) => {
      const source = await readFile(args.path, 'utf8');
      const loader = args.path.endsWith('.tsx') ? 'tsx' : 'ts';
      // A component that declares 'use memo' renders here as the app ships it: through the React
      // Compiler with the app's options, so a contract sees the compiler's memoization.
      if (!source.includes("'use memo'")) return { contents: answered(source), loader };
      const compiled = await transformAsync(source, {
        filename: args.path,
        babelrc: false,
        configFile: false,
        parserOpts: { plugins: ['typescript', 'jsx'] },
        plugins: [['babel-plugin-react-compiler', REACT_COMPILER_OPTIONS]],
      });
      if (!compiled?.code) throw new Error(`The React Compiler returned nothing for ${args.path}`);
      return { contents: answered(compiled.code), loader };
    });
  },
};

/** What every build of the named fixtures (fixtures/<name>.tsx) shares. */
function bundleOptions(fixtures: readonly string[]) {
  return {
    entrypoints: fixtures.map((name) => join(import.meta.dir, 'fixtures', `${name}.tsx`)),
    naming: '[name].[ext]',
    target: 'browser',
    minify: CONTRACT_BUNDLE_MINIFY,
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
      'process.env.NEXT_PUBLIC_SUPABASE_URL': JSON.stringify(CONTRACT_SUPABASE_URL),
      'process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(CONTRACT_SUPABASE_PUBLISHABLE_KEY),
      // Two offered wholesalers; only the first asks for a password (next.config.ts).
      'process.env.WERKFLOW_WHOLESALER_PASSWORD_FIELDS': JSON.stringify('10'),
      'process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA': JSON.stringify('contract-build'),
    },
    plugins: [contractReplacements, appSource],
  } satisfies Bun.BuildConfig;
}

/**
 * Builds one self-contained script per named fixture, so a test loads, and depends on, only what its
 * fixture imports. A module's effects at load reach the fixtures that contain it and no others.
 */
export async function buildContractBundle(outdir: string, fixtures: readonly string[]) {
  return Bun.build({ ...bundleOptions(fixtures), outdir, format: 'iife' });
}

/** The app's compiled stylesheet, and the class names Tailwind found in the app's source. */
export async function buildContractStylesheet(): Promise<{ css: string; scanned: string[] }> {
  const stylesheet = await compile(await readFile(join(repository, 'app/globals.css'), 'utf8'), {
    base: join(repository, 'app'),
    onDependency() {},
  });
  const scanned = new Scanner({ sources: stylesheet.sources }).scan();
  return { css: stylesheet.build(scanned), scanned };
}

/**
 * Writes what scripts/ci/component-specs.ts compares between two trees: which modules every fixture
 * imports, and the stylesheet. Shared chunks keep the scripts small, which nothing here reads.
 */
async function writeComparison(directory: string): Promise<void> {
  const files = await Array.fromAsync(new Glob('fixtures/*.tsx').scan(import.meta.dir));
  const [{ metafile }, { css, scanned }] = await Promise.all([
    Bun.build({
      ...bundleOptions(files.map((file) => basename(file, '.tsx')).sort()),
      format: 'esm',
      splitting: true,
      metafile: true,
    }),
    buildContractStylesheet(),
  ]);
  await Promise.all([
    writeFile(join(directory, 'metafile.json'), JSON.stringify(metafile)),
    writeFile(join(directory, 'app.css'), css),
    writeFile(join(directory, 'scanned.json'), JSON.stringify(scanned)),
  ]);
}

if (import.meta.main) {
  const directory = process.argv[2];
  if (!directory) throw new Error('Usage: bun tests/ui-contracts/bundle.ts <directory>');
  await writeComparison(directory);
}
