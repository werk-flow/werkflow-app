import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { z } from '../../zod';
import { codeOf, readSpecInputs, type SpecInputs } from './contract-inputs';
import {
  applicableRules,
  changedRules,
  classReader,
  readStylesheet,
  requiredNames,
  type StyleUse,
} from './contract-styles';

const metafileSchema = z.object({
  inputs: z.record(
    z.string(),
    z.object({
      imports: z.array(
        z.object({
          path: z.string(),
          original: z.string().optional(),
          // The module a lazy import loads; `path` then names the chunk that holds it.
          entryPoint: z.string().optional(),
        }),
      ),
    }),
  ),
});

/** One tree's contract build, as `tests/ui-contracts/bundle.ts <directory>` writes it. */
export type ContractBuild = {
  root: string;
  /** The tree's tracked files. */
  paths: readonly string[];
  metafile: unknown;
  css: string;
  scanned: readonly string[];
};

type Source = { text: string; code: string };
/** Sources by extension and text, so a file both trees share is read as code once. */
type SourceCache = Map<string, Source>;

/** A file's text, and its code without the types and comments that change no contract. */
function readSource(path: string, cache: SourceCache): Source {
  const text = readFileSync(path, 'utf8');
  const key = `${posix.extname(path)}\0${text}`;
  const known = cache.get(key);
  if (known) return known;
  const source = { text, code: codeOf(path, text) };
  cache.set(key, source);
  return source;
}

const INSTALLED = 'node_modules/';
/** A bundled file from its tree's root. The base links the checkout's packages, so theirs start at their folder. */
const inTree = (path: string): string =>
  path.includes(INSTALLED) ? path.slice(path.indexOf(INSTALLED)) : posix.normalize(path);

type BundleGraph = ReadonlyMap<string, readonly { original: string; file: string }[]>;

/**
 * The build's own graph, replacements applied, lazy imports and installed packages included. A rule
 * that leads an import to another package so changes the graph, though no file of ours differs.
 */
function bundleGraph(metafile: unknown): BundleGraph {
  return new Map(
    Object.entries(metafileSchema.parse(metafile).inputs).map(([path, { imports }]) => [
      inTree(path),
      imports.map((entry) => {
        const [original, file] = [entry.original ?? '', inTree(entry.entryPoint ?? entry.path)];
        // The runner adds a stand-in by its absolute path, which differs between two equal trees.
        return { original: posix.isAbsolute(original) ? file : original, file };
      }),
    ]),
  );
}

type ContractTree = {
  graph: BundleGraph;
  read: (file: string) => Source;
  specs: ReadonlyMap<string, SpecInputs | undefined>;
};

function readTree({ root, paths, metafile }: ContractBuild, cache: SourceCache): ContractTree {
  const sources = new Map<string, Source>();
  const read = (file: string): Source => {
    const source = sources.get(file) ?? readSource(join(root, file), cache);
    sources.set(file, source);
    return source;
  };
  return {
    graph: bundleGraph(metafile),
    read,
    specs: readSpecInputs(root, paths, (file) => read(file).code),
  };
}

/** Each bundled file that reaches a changed one, with the changed file it reaches. */
function reachesChanged(graph: BundleGraph, changed: ReadonlySet<string>): Map<string, string> {
  const importers = new Map<string, string[]>();
  for (const [file, imports] of graph)
    for (const target of imports) importers.set(target.file, [...(importers.get(target.file) ?? []), file]);
  const reaches = new Map([...changed].map((file) => [file, file]));
  for (const [file, origin] of reaches)
    for (const importer of importers.get(file) ?? [])
      if (!reaches.has(importer)) reaches.set(importer, origin);
  return reaches;
}

function reachedFrom(graph: BundleGraph, roots: Iterable<string>): Set<string> {
  const files = new Set(roots);
  for (const file of files) for (const target of graph.get(file) ?? []) files.add(target.file);
  return files;
}

/** Whether the rules that can apply to a page of these files differ, for files both trees share. */
function styleComparison(base: ContractBuild, head: ContractBuild, { graph, read }: ContractTree) {
  if (base.css === head.css) return () => false;
  const [before, after] = changedRules(readStylesheet(base.css), readStylesheet(head.css));
  const scanned = [new Set(base.scanned), new Set(head.scanned)] as const;
  const classesIn = classReader(requiredNames([...before, ...after]));
  const uses = new Map<string, StyleUse>();
  const useOf = (file: string): StyleUse => {
    const known = uses.get(file);
    if (known) return known;
    const { text, code } = read(file);
    const use = { classes: classesIn(text), variables: code.match(/--[a-z][\w-]*/g) ?? [] };
    uses.set(file, use);
    return use;
  };
  const useOfAll = (used: readonly StyleUse[]): StyleUse => ({
    classes: [...new Set(used.flatMap(({ classes }) => classes))],
    variables: [...new Set(used.flatMap(({ variables }) => variables))],
  });
  const pages = new Map<string, StyleUse>();
  const ours = (file: string): boolean => graph.has(file) && !file.startsWith(INSTALLED);
  return ({ fixtures, modules }: SpecInputs): boolean => {
    const key = [...fixtures].join('\n');
    const page = pages.get(key) ?? useOfAll([...reachedFrom(graph, fixtures)].filter(ours).map(useOf));
    pages.set(key, page);
    const use = useOfAll([page, ...[...modules].map(useOf)]);
    return (
      applicableRules(before, use, scanned[0]).join('\n') !==
      applicableRules(after, use, scanned[1]).join('\n')
    );
  };
}

/** Whether a file differs between two trees: `code` for a module that runs, `bytes` for one that is read. */
function fileComparison(base: ContractBuild, head: ContractBuild, before: ContractTree, after: ContractTree) {
  const [then, now] = [new Set(base.paths), new Set(head.paths)];
  const known = new Map<string, boolean>();
  const bytes = (file: string): boolean => {
    const answer =
      known.get(file) ??
      (!then.has(file) ||
        !now.has(file) ||
        !readFileSync(join(base.root, file)).equals(readFileSync(join(head.root, file))));
    known.set(file, answer);
    return answer;
  };
  const code = (file: string): boolean =>
    bytes(file) &&
    !(
      /\.tsx?$/.test(file) &&
      then.has(file) &&
      now.has(file) &&
      before.read(file).code === after.read(file).code
    );
  return { bytes, code };
}

/**
 * The contract specs whose inputs differ between two trees, each with the first thing that differs.
 * Inputs are the modules a spec runs, the files they load or name, every module its fixtures bundle
 * with the runner's replacements applied, and the stylesheet's rules that can apply there. A spec that
 * loads a path only its run knows is always among them. What both builds share, installed packages and
 * the browser among them, is the caller's to compare. Two style changes stay unseen until the next full
 * run: a class name joined at run time from parts, when the source also spells it whole elsewhere, and
 * one only a package sets.
 */
export function affectedContracts(base: ContractBuild, head: ContractBuild): Map<string, string> {
  const cache: SourceCache = new Map();
  const before = readTree(base, cache);
  const after = readTree(head, cache);
  const differs = fileComparison(base, head, before, after);
  const changed = new Set(
    [...new Set([...before.graph.keys(), ...after.graph.keys()])].filter(
      (file) =>
        JSON.stringify(before.graph.get(file)) !== JSON.stringify(after.graph.get(file)) ||
        // `wholeAreasReason` runs every spec when an installed package changes.
        (!file.startsWith(INSTALLED) && differs.code(file)),
    ),
  );
  // An import the change took away already marks its importer as changed, so the head's graph is enough.
  const reaches = reachesChanged(after.graph, changed);
  const styled = styleComparison(base, head, after);
  const difference = (then: SpecInputs, now: SpecInputs): string | undefined => {
    // A spec that runs, reads or opens another set of files differs, whatever is in them.
    for (const kind of ['modules', 'data', 'fixtures'] as const)
      for (const file of now[kind].symmetricDifference(then[kind])) return file;
    const own = [...now.modules].find(differs.code) ?? [...now.data].find(differs.bytes);
    if (own) return own;
    for (const fixture of now.fixtures) {
      const origin = reaches.get(fixture);
      if (origin) return origin;
    }
    if (now.styled && styled(now)) return 'app/globals.css';
    return now.anything ? 'a path only its run knows' : undefined;
  };
  return new Map(
    [...after.specs].flatMap(([name, now]) => {
      const then = before.specs.get(name);
      const reason = !before.specs.has(name)
        ? name
        : then && now
          ? difference(then, now)
          : 'an import that does not resolve';
      return reason ? [[name, reason] as const] : [];
    }),
  );
}
