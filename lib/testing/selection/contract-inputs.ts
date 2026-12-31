import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { sourceImportGraph } from '../evidence/group-evidence';
import { closure } from './fast-tier';
import { openedFixtures } from './opened-fixtures';
import { readPaths } from './read-paths';

const CONTRACTS = 'tests/ui-contracts';
const FIXTURE = /^tests\/ui-contracts\/fixtures\/([^/]+)\.tsx$/;
/** Opens the page its caller names and loads the stylesheet its caller asks for. */
const OPENER = `${CONTRACTS}/open-fixture.ts`;
/** They read only the run's own lock and, for the text of an error, the fixtures' names. */
const READS_NO_INPUT = new Set([OPENER, 'lib/testing/runner/workspace-test-lock.ts']);
const LOADS_STYLESHEET = /stylesheet|WERKFLOW_UI_CONTRACT_CSS/;
const MODULE = /\.[cm]?[jt]sx?$/;

const TRANSPILERS = {
  ts: new Bun.Transpiler({ loader: 'ts', target: 'browser', logLevel: 'error' }),
  tsx: new Bun.Transpiler({ loader: 'tsx', target: 'browser', logLevel: 'error' }),
};

/** A file's code without the types and comments that change no contract; any other file's own text. */
export function codeOf(file: string, text: string): string {
  const extension = posix.extname(file).slice(1);
  return extension === 'ts' || extension === 'tsx' ? TRANSPILERS[extension].transformSync(text) : text;
}

export type SpecFiles = {
  /** The spec and every module it runs, one it starts by its path included. */
  modules: ReadonlySet<string>;
  /** The files those modules load or name, whose every byte counts. */
  data: ReadonlySet<string>;
  /** Whether one of them loads a path whose start only the run knows, so any file can be its input. */
  anything: boolean;
};

/** What a contract spec runs with, besides what its fixtures bundle. */
export type SpecInputs = SpecFiles & {
  /** The fixture files it can open. */
  fixtures: ReadonlySet<string>;
  /** Whether it loads the app's stylesheet. */
  styled: boolean;
};

type Tree = { tracked: ReadonlySet<string>; folders: ReadonlyMap<string, readonly string[]> };

function readFolders(paths: readonly string[]): Map<string, string[]> {
  const folders = new Map<string, string[]>();
  for (const path of paths)
    for (let folder = posix.dirname(path); folder !== '.'; folder = posix.dirname(folder)) {
      const files = folders.get(folder);
      if (files) files.push(path);
      else folders.set(folder, [path]);
    }
  return folders;
}

type NamedFiles = {
  files: string[];
  /** Those named by themselves that can run, such as a script the spec starts. */
  modules: string[];
  anything: boolean;
};

/**
 * The files a module's code names, from the repository's root or from its own folder, and those its
 * paths lead to. A folder counts with all it holds, for the run can complete the name.
 */
function namedFiles(tree: Tree, module: string, code: string): NamedFiles {
  if (READS_NO_INPUT.has(module)) return { files: [], modules: [], anything: false };
  const { paths: loaded, ends } = readPaths(module, code);
  const names = [...code.matchAll(/["'`}]([\w@./()[\]-]+)(["'`]|\$\{)/g)].flatMap(([, text = '', end]) => {
    // The last part of a name that goes on at run time is no folder yet.
    const name = (end === '${' ? text.slice(0, text.lastIndexOf('/') + 1) : text).replace(/^\/|\/$/g, '');
    if (!/[a-z\d]/i.test(name)) return [];
    return [posix.normalize(name), posix.join(posix.dirname(module), name)];
  });
  const paths = [...new Set([...loaded, ...names])];
  const ended = [...tree.tracked].filter((path) =>
    ends.some(
      (end) => end && (`/${path}`.endsWith(end) || (end.startsWith('/') && `/${path}`.includes(`${end}/`))),
    ),
  );
  return {
    files: [
      ...paths.flatMap((path) => (tree.tracked.has(path) ? path : (tree.folders.get(path) ?? []))),
      ...ended,
    ],
    modules: paths.filter((path) => tree.tracked.has(path) && MODULE.test(path)),
    anything: ends.includes(''),
  };
}

/**
 * The files every contract spec of the tree at `root` runs with, besides its fixtures; undefined for
 * one whose imports do not all resolve. A `deleted` file counts where a spec loads or names it.
 */
export function readSpecFiles(
  root: string,
  paths: readonly string[],
  deleted: readonly string[] = [],
  read: (file: string) => string = (file) => codeOf(file, readFileSync(join(root, file), 'utf8')),
): Map<string, SpecFiles | undefined> {
  const known = [...paths, ...deleted];
  const tree: Tree = { tracked: new Set(known), folders: readFolders(known) };
  const specs = paths.filter((file) => file.startsWith(`${CONTRACTS}/`) && file.endsWith('.spec.ts'));
  const runs = new Map<string, string[]>();
  const named = new Map<string, NamedFiles>();
  for (let entries = specs; entries.length; ) {
    const started = new Set<string>();
    for (const [file, imports] of sourceImportGraph(root, paths, entries, 'runtime')) {
      if (runs.has(file)) continue;
      const found = namedFiles(tree, file, read(file));
      runs.set(file, [...imports, ...found.modules]);
      named.set(file, found);
      for (const path of found.modules) started.add(path);
    }
    entries = [...started].filter((file) => !runs.has(file));
  }
  return new Map(
    specs.map((spec) => {
      const { files: modules, unresolved } = closure(runs, [spec]);
      const found = [...modules].flatMap((file) => named.get(file) ?? []);
      return [
        spec,
        unresolved
          ? undefined
          : {
              modules,
              data: new Set(found.flatMap(({ files }) => files)),
              anything: found.some(({ anything }) => anything),
            },
      ];
    }),
  );
}

/** Every contract spec of the tree at `root`; undefined for one whose imports do not all resolve. */
export function readSpecInputs(
  root: string,
  paths: readonly string[],
  read: (file: string) => string,
): Map<string, SpecInputs | undefined> {
  const specs = readSpecFiles(root, paths, [], read);
  const opened = openedFixtures(
    posix.join(root, CONTRACTS),
    paths.flatMap((path) => FIXTURE.exec(path)?.[1] ?? []),
    [...specs].flatMap(([spec, files]) => (files ? [posix.relative(CONTRACTS, spec)] : [])),
  );
  return new Map(
    [...specs].map(([spec, files]) => {
      const fixtures = opened.get(posix.relative(CONTRACTS, spec));
      if (!files || !fixtures) return [spec, undefined];
      return [
        spec,
        {
          ...files,
          fixtures: new Set([...fixtures].map((name) => `${CONTRACTS}/fixtures/${name}.tsx`)),
          styled: [...files.modules].some((file) => file !== OPENER && LOADS_STYLESHEET.test(read(file))),
        },
      ];
    }),
  );
}
