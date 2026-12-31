import { posix } from 'node:path';
import { sourceImportGraph } from '../evidence/group-evidence';
import { closure } from './fast-tier';
import { openedFixtures } from './opened-fixtures';

const CONTRACTS = 'tests/ui-contracts';
const FIXTURE = /^tests\/ui-contracts\/fixtures\/([^/]+)\.tsx$/;
/** Opens the page its caller names and loads the stylesheet its caller asks for. */
const OPENER = `${CONTRACTS}/open-fixture.ts`;
/** They read only the run's own lock and, for the text of an error, the fixtures' names. */
const READS_NO_INPUT = new Set([OPENER, 'lib/testing/runner/workspace-test-lock.ts']);
const LOADS_STYLESHEET = /stylesheet|WERKFLOW_UI_CONTRACT_CSS/;
const LOADS_FILES = /["'](?:node:)?fs(?:\/promises)?["']/;
const MODULE = /\.[cm]?[jt]sx?$/;

/** What a contract spec runs with, besides what its fixtures bundle. */
export type SpecInputs = {
  /** The spec and every module it runs, one it starts by its path included. */
  modules: ReadonlySet<string>;
  /** The files those modules name, whose every byte counts. */
  data: ReadonlySet<string>;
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

/**
 * The files a module's code names, from the repository's root or from its own folder. A module that
 * loads files can put a name together at run time, so a folder it names counts with all it holds.
 */
function namedFiles(tree: Tree, module: string, code: string): { files: string[]; inFolders: string[] } {
  const named = { files: new Set<string>(), inFolders: new Set<string>() };
  if (READS_NO_INPUT.has(module)) return { files: [], inFolders: [] };
  const loadsFiles = LOADS_FILES.test(code);
  for (const [, text = '', end] of code.matchAll(/["'`}]([\w@./()[\]-]+)(["'`]|\$\{)/g)) {
    // The last part of a name that goes on at run time is no folder yet.
    const name = (end === '${' ? text.slice(0, text.lastIndexOf('/') + 1) : text).replace(/^\/|\/$/g, '');
    if (!/[a-z\d]/i.test(name)) continue;
    for (const path of [posix.normalize(name), posix.join(posix.dirname(module), name)])
      if (tree.tracked.has(path)) named.files.add(path);
      else if (loadsFiles) for (const file of tree.folders.get(path) ?? []) named.inFolders.add(file);
  }
  return { files: [...named.files], inFolders: [...named.inFolders] };
}

/** Every contract spec of the tree at `root`; undefined for one whose imports do not all resolve. */
export function readSpecInputs(
  root: string,
  paths: readonly string[],
  codeOf: (file: string) => string,
): Map<string, SpecInputs | undefined> {
  const tree: Tree = { tracked: new Set(paths), folders: readFolders(paths) };
  const specs = paths.filter((file) => file.startsWith(`${CONTRACTS}/`) && file.endsWith('.spec.ts'));
  const runs = new Map<string, string[]>();
  const data = new Map<string, string[]>();
  for (let entries = specs; entries.length; ) {
    const started = new Set<string>();
    for (const [file, imports] of sourceImportGraph(root, paths, entries, 'runtime')) {
      if (runs.has(file)) continue;
      const { files, inFolders } = namedFiles(tree, file, codeOf(file));
      const modules = files.filter((name) => MODULE.test(name));
      runs.set(file, [...imports, ...modules]);
      data.set(file, [...files, ...inFolders]);
      for (const path of modules) started.add(path);
    }
    entries = [...started].filter((file) => !runs.has(file));
  }
  const reached = new Map(specs.map((spec) => [spec, closure(runs, [spec])]));
  const resolved = specs.filter((spec) => !reached.get(spec)?.unresolved);
  const opened = openedFixtures(
    posix.join(root, CONTRACTS),
    paths.flatMap((path) => FIXTURE.exec(path)?.[1] ?? []),
    resolved.map((spec) => posix.relative(CONTRACTS, spec)),
  );
  return new Map(
    specs.map((spec) => {
      const fixtures = opened.get(posix.relative(CONTRACTS, spec));
      const modules = reached.get(spec)?.files;
      if (!fixtures || !modules) return [spec, undefined];
      return [
        spec,
        {
          modules,
          data: new Set([...modules].flatMap((file) => data.get(file) ?? [])),
          fixtures: new Set([...fixtures].map((name) => `${CONTRACTS}/fixtures/${name}.tsx`)),
          styled: [...modules].some((file) => file !== OPENER && LOADS_STYLESHEET.test(codeOf(file))),
        },
      ];
    }),
  );
}
