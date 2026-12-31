import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

import { readPng, writePng } from './playwright-png';

// Redraws the visual references after a merge of main (docs/technical/standards-audit.md, "Redraw
// after merging main"). Each reference first takes its merged version: where only one side changed a
// pixel or a line since the merge base, that side's. The ordinary update run then renders every page
// against these. A reference it leaves alone is explained: the merged tree draws exactly what main
// and this branch had each accepted. A reference it rewrites is not. If this branch had changed it,
// the picture is this branch's to inspect and the new render waits beside the checkout. If not, the
// merged tree draws something nobody accepted, and nothing is written at all.

export const REFERENCE_FOLDER = 'tests/audit/visual/references.spec.ts-snapshots';
const REDRAWS = '.agent-logs/visual-redraw';

type File = Buffer | undefined;
type Sides = { base: File; ours: File; theirs: File };

const same = (one: File, other: File): boolean =>
  one === undefined || other === undefined ? one === other : one.equals(other);

/** The image where each pixel comes from the side that changed it, or nothing where both did. */
function mergedImage(base: Buffer, ours: Buffer, theirs: Buffer): File {
  const [before, own, main] = [readPng(base), readPng(ours), readPng(theirs)];
  for (const image of [own, main])
    if (image.width !== before.width || image.height !== before.height) return undefined;
  const pixels = (data: Uint8Array): DataView => new DataView(data.buffer, data.byteOffset, data.byteLength);
  const [was, kept, taken] = [pixels(before.data), pixels(own.data), pixels(main.data)];
  for (let at = 0; at < own.data.length; at += 4) {
    const [old, mine, new_] = [was.getUint32(at), kept.getUint32(at), taken.getUint32(at)];
    if (new_ === old || new_ === mine) continue;
    if (mine !== old) return undefined;
    kept.setUint32(at, new_);
  }
  return writePng(own);
}

/** The text where each line comes from the side that changed it, or nothing where both did. */
function mergedText(base: Buffer, ours: Buffer, theirs: Buffer): File {
  const folder = mkdtempSync(join(tmpdir(), 'reference-merge-'));
  try {
    const paths = [ours, base, theirs].map((text, index) => {
      const path = join(folder, String(index));
      writeFileSync(path, text);
      return path;
    });
    return execFileSync('git', ['merge-file', '-p', ...paths], { stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (error) {
    // git answers the number of conflicts as its exit code, and 255 for its own failure.
    const conflicts = error instanceof Error && 'status' in error ? Number(error.status) : NaN;
    if (!(conflicts < 128)) throw error;
    // -- The conflict is the answer: the caller hands this reference to a person.
    return undefined;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** One reference file after the merge, or a conflict when both sides changed the same part of it. */
function mergedReference(path: string, { base, ours, theirs }: Sides): { file: File } | 'conflict' {
  if (same(ours, base) || same(ours, theirs)) return { file: theirs };
  if (same(theirs, base)) return { file: ours };
  if (!base || !ours || !theirs) return 'conflict';
  const file = (path.endsWith('.png') ? mergedImage : mergedText)(base, ours, theirs);
  return file ? { file } : 'conflict';
}

type Git = (...args: string[]) => Buffer;

const gitIn =
  (repository: string): Git =>
  (...args) =>
    execFileSync('git', args, { cwd: repository, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] });

/** The entries of a `-z` answer. */
const entriesOf = (answer: Buffer): string[] => answer.toString('utf8').split('\0').filter(Boolean);
/** The path of an index or tree entry. */
const pathOf = (entry: string): string => entry.split('\t')[1] ?? '';
const lineOf = (answer: Buffer): string => answer.toString('utf8').trim();

type Merge = {
  ours: string;
  theirs: string;
  base: string;
  /** The index entries of the references an open merge left in conflict. */
  conflicts: string[];
};

/** The merge of `main` this checkout just made: an open one, or the commit it stands on. */
function findMerge(git: Git, repository: string, main: string): Merge {
  const open = existsSync(resolve(repository, lineOf(git('rev-parse', '--git-path', 'MERGE_HEAD'))));
  const [ours, theirs, ...more] = open
    ? [lineOf(git('rev-parse', 'HEAD')), lineOf(git('rev-parse', 'MERGE_HEAD'))]
    : lineOf(git('rev-list', '--parents', '-n', '1', 'HEAD'))
        .split(' ')
        .slice(1);
  if (!ours || !theirs || more.length)
    throw new Error('Merge main first: this checkout neither stands on a merge nor has one open.');
  if (lineOf(git('merge-base', theirs, main)) !== theirs)
    throw new Error(`The merged commit ${theirs.slice(0, 10)} is not on ${main}.`);
  return {
    ours,
    theirs,
    base: lineOf(git('merge-base', ours, theirs)),
    conflicts: entriesOf(git('ls-files', '-u', '-z')),
  };
}

/** Refuses a checkout whose references are not what the merge left, or whose merge has other conflicts. */
function requireMergedReferences(git: Git, conflicts: readonly string[]): void {
  const open = new Set(conflicts.map(pathOf));
  const foreign = [...open].filter((path) => !path.startsWith(`${REFERENCE_FOLDER}/`));
  if (foreign.length) throw new Error(`Resolve these conflicts first: ${foreign.join(', ')}.`);
  const edited = [
    ...entriesOf(git('diff', '--name-only', '-z', '--', REFERENCE_FOLDER)),
    ...entriesOf(git('ls-files', '--others', '--exclude-standard', '-z', '--', REFERENCE_FOLDER)),
  ].filter((path) => !open.has(path));
  if (edited.length) throw new Error(`Commit or restore the references you changed first: ${edited[0]}.`);
}

/** The references as files of a checkout, with the versions and the conflicts from before a run. */
class ReferenceFiles {
  readonly before: ReadonlyMap<string, Buffer>;

  constructor(
    private readonly repository: string,
    private readonly conflicts: readonly string[],
  ) {
    this.before = this.read();
  }

  read(): Map<string, Buffer> {
    const folder = join(this.repository, REFERENCE_FOLDER);
    return new Map(readdirSync(folder).map((file) => [file, readFileSync(join(folder, file))]));
  }

  put(file: string, content: File): void {
    const path = join(this.repository, REFERENCE_FOLDER, file);
    if (content) writeFileSync(path, content);
    else rmSync(path, { force: true });
  }

  /** Stages an open merge's references: a run lists files from the index, where a conflict names each three times. */
  stage(): void {
    if (this.conflicts.length)
      execFileSync('git', ['add', '-A', '--', REFERENCE_FOLDER], { cwd: this.repository });
  }

  /** Puts the files `chosen` names back as they were, with their conflicts open again. */
  restore(chosen: (file: string) => boolean): void {
    for (const file of new Set([...this.before.keys(), ...this.read().keys()]))
      if (chosen(file)) this.put(file, this.before.get(file));
    // Staging the merged versions for the run also restaged texts git had merged beside their picture.
    this.stage();
    const entries = this.conflicts.filter((entry) => chosen(basename(pathOf(entry))));
    if (!entries.length) return;
    const closed = [...new Set(entries.map(pathOf))].map((path) => `0 ${'0'.repeat(40)}\t${path}`);
    execFileSync('git', ['update-index', '-z', '--index-info'], {
      cwd: this.repository,
      input: [...closed, ...entries].map((entry) => `${entry}\0`).join(''),
    });
  }
}

type Plan = {
  /** Each reference as the merge should leave it; where both sides changed one part, this branch's. */
  files: ReadonlyMap<string, File>;
  conflicts: ReadonlySet<string>;
  /** The references each side changed since the merge base. */
  ours: ReadonlySet<string>;
  theirs: ReadonlySet<string>;
};

function planReferences(git: Git, { base, ours, theirs }: Merge): Plan {
  const tree = (commit: string): Map<string, string> =>
    new Map(
      entriesOf(git('ls-tree', '-r', '-z', commit, '--', REFERENCE_FOLDER)).map((entry) => [
        basename(pathOf(entry)),
        entry.split(/\s/)[2] ?? '',
      ]),
    );
  const versions = { base: tree(base), ours: tree(ours), theirs: tree(theirs) };
  const contentOf = (side: keyof typeof versions, file: string): File => {
    const blob = versions[side].get(file);
    return blob ? git('cat-file', 'blob', blob) : undefined;
  };
  const changed = (side: 'ours' | 'theirs'): string[] =>
    [...new Set([...versions.base.keys(), ...versions[side].keys()])].filter(
      (file) => versions.base.get(file) !== versions[side].get(file),
    );
  const [own, main] = [changed('ours'), changed('theirs')];
  const files = new Map<string, File>();
  const conflicts = new Set<string>();
  for (const file of new Set([...own, ...main])) {
    const merged = mergedReference(file, {
      base: contentOf('base', file),
      ours: contentOf('ours', file),
      theirs: contentOf('theirs', file),
    });
    if (merged === 'conflict') conflicts.add(nameOf(file));
    else files.set(file, merged.file);
  }
  // An image and its text move together: where one conflicts, both start from this branch's version.
  for (const file of new Set([...own, ...main]))
    if (conflicts.has(nameOf(file))) files.set(file, contentOf('ours', file));
  return { files, conflicts, ours: new Set(own.map(nameOf)), theirs: new Set(main.map(nameOf)) };
}

/** What a reference's name says without its file type: the image and its text are one reference. */
const nameOf = (file: string): string => file.replace(/-linux\.(png|txt)$/, '');

export type Redraw = {
  /** Every reference main changed for this branch, with the commits that explain it. */
  main: { name: string; over: 'main' | 'both'; commits: string[] }[];
  /** This branch's own references that draw something new: rendered, not written. */
  inspect: string[];
  /** References this branch never changed that draw something new: nothing was written. */
  unexplained: string[];
  /** The report, the versions from before and the renders that were not written. */
  folder: string;
};

/**
 * Redraws the references of `repository` after its merge of `main`. `render` is the update run, which
 * rewrites each reference that its page no longer matches; it answers its exit code. A failed run puts
 * every reference back as it was and throws.
 */
export async function redrawReferences({
  repository,
  main,
  run,
  render,
}: {
  repository: string;
  main: string;
  /** Names the folder of this redraw. */
  run: string;
  render: () => Promise<number>;
}): Promise<Redraw> {
  const git = gitIn(repository);
  const merge = findMerge(git, repository, main);
  requireMergedReferences(git, merge.conflicts);
  const plan = planReferences(git, merge);
  const files = new ReferenceFiles(repository, merge.conflicts);
  const folder = join(REDRAWS, run);
  const keep = (kind: string, kept: ReadonlyMap<string, Buffer>): void => {
    mkdirSync(join(repository, folder, kind), { recursive: true });
    for (const [file, content] of kept) writeFileSync(join(repository, folder, kind, file), content);
  };
  keep('before', files.before);

  let expected: Map<string, Buffer>;
  let rendered: Map<string, Buffer>;
  try {
    for (const [file, content] of plan.files) files.put(file, content);
    files.stage();
    expected = files.read();
    const code = await render();
    if (code !== 0) throw new Error(`The update run failed with exit code ${code}; no reference changed.`);
    rendered = files.read();
  } catch (error) {
    files.restore(() => true);
    throw error;
  }

  const redrawn = [...new Set([...expected.keys(), ...rendered.keys()])].filter(
    (file) => !same(expected.get(file), rendered.get(file)),
  );
  const names = [...new Set(redrawn.map(nameOf))].sort();
  const unexplained = names.filter((name) => !plan.ours.has(name));
  keep('rendered', new Map([...rendered].filter(([file]) => names.includes(nameOf(file)))));
  files.restore((file) => unexplained.length > 0 || names.includes(nameOf(file)));
  return {
    main: [...plan.theirs]
      .filter((name) => !names.includes(name) && !plan.conflicts.has(name))
      .sort()
      .map((name) => ({
        name,
        over: plan.ours.has(name) ? 'both' : 'main',
        commits: commitsThatChanged(git, merge, name),
      })),
    inspect: names.filter((name) => plan.ours.has(name)),
    unexplained,
    folder,
  };
}

/** The commits of main that changed a reference, newest first. */
function commitsThatChanged(git: Git, { base, theirs }: Merge, name: string): string[] {
  const files = ['png', 'txt'].map((type) => `${REFERENCE_FOLDER}/${name}-linux.${type}`);
  return lineOf(git('log', '--format=%h %s', `${base}..${theirs}`, '--', ...files)).split('\n');
}

/** The report of a redraw: why each reference changed, and what is left to do. */
export function redrawReport({ main, inspect, unexplained, folder }: Redraw): string {
  const list = (items: readonly string[]): string => items.map((item) => `- ${item}`).join('\n');
  const parts = unexplained.length
    ? [
        `## Stopped: neither main nor this branch explains these ${unexplained.length} references\n\nNo reference was written. Find what changed them. The new pictures are in \`${folder}/rendered\`.\n\n${list(unexplained)}`,
      ]
    : [
        `## Changed by main: ${main.length}\n\n${list(
          main.map(
            ({ name, over, commits }) =>
              `${name}: ${commits.join('; ')}${over === 'both' ? ' (beside this branch’s own accepted change)' : ''}`,
          ),
        )}`,
      ];
  if (inspect.length)
    parts.push(
      `## Yours to inspect: ${inspect.length}\n\nThis branch changed these references and the merged tree draws them differently again. They were not written. Compare each picture in \`${folder}/rendered\` with \`${folder}/before\`. Copy each one you accept into \`${REFERENCE_FOLDER}\`.\n\n${list(inspect)}`,
    );
  return `# Visual references after merging main\n\n${parts.join('\n\n')}\n`;
}
