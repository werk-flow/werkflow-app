import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { readPng, writePng } from './playwright-png';

// Redraws the visual references after a merge of main (docs/technical/standards-audit.md, "Redraw
// after merging main"). Each reference first takes its merged version: git's, or a picture joined from
// both sides where each changed other pixels. The ordinary update run then renders every page against
// these. A reference it leaves alone is explained: the merged tree draws exactly what main and this
// branch had each accepted. A reference it rewrites is not. If this branch had changed it, or both
// sides changed one part of it, it is this branch's to inspect: it stays as it was, its conflict stays
// open, and the new render waits beside the checkout. If not, the merged tree draws something nobody
// accepted, and nothing is written at all.

export const REFERENCE_FOLDER = 'tests/audit/visual/references.spec.ts-snapshots';
const REDRAWS = '.agent-logs/visual-redraw';

type File = Buffer | undefined;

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

type Merge = { ours: string; theirs: string; base: string; open: boolean };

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
  return { ours, theirs, base: lineOf(git('merge-base', ours, theirs)), open };
}

/** The references as files of a checkout, with their content from before a run. */
class ReferenceFiles {
  readonly before: ReadonlyMap<string, Buffer>;

  constructor(private readonly repository: string) {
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

  /** Puts the files `chosen` names back as they were. */
  restore(chosen: (file: string) => boolean): void {
    for (const file of new Set([...this.before.keys(), ...this.read().keys()]))
      if (chosen(file)) this.put(file, this.before.get(file));
  }
}

type Plan = {
  /** Each changed reference as the merge should leave it; where the sides conflict, this branch's. */
  files: ReadonlyMap<string, File>;
  conflicts: ReadonlySet<string>;
  /** The conflicts in which one side deleted the reference. */
  deleted: ReadonlySet<string>;
  /** The references of each side and of git's merge, each with its blob. */
  accepted: readonly ReadonlyMap<string, string>[];
  /** Git's merge alone, as it leaves the conflicts. */
  joined: ReadonlyMap<string, string>;
  /** The references each side changed since the merge base. */
  ours: ReadonlySet<string>;
  theirs: ReadonlySet<string>;
};

/** The references in a commit or tree, each with its blob. */
const referencesIn = (git: Git, tree: string): Map<string, string> =>
  new Map(
    entriesOf(git('ls-tree', '-r', '-z', tree, '--', REFERENCE_FOLDER)).map((entry) => [
      basename(pathOf(entry)),
      entry.split(/\s/)[2] ?? '',
    ]),
  );

/** What git itself merges: the tree, and the files it leaves in conflict. */
function gitMerge(repository: string, { ours, theirs }: Merge): { tree: string; conflicts: Set<string> } {
  const { status, stdout } = spawnSync(
    'git',
    ['merge-tree', '--write-tree', '-z', '--name-only', '--no-messages', ours, theirs],
    { cwd: repository, encoding: 'utf8', maxBuffer: 1 << 28 },
  );
  // Exit 1 names conflicts; anything above is git's own failure.
  if (status !== 0 && status !== 1) throw new Error('git merge-tree could not merge the two sides.');
  const [tree = '', ...paths] = stdout.split('\0').filter(Boolean);
  return { tree, conflicts: new Set(paths) };
}

/** Decides each reference from git's merge of the two sides, and joins the pictures git cannot. */
function planReferences(git: Git, repository: string, merge: Merge): Plan {
  const merged = gitMerge(repository, merge);
  const [base, ours, theirs, joined] = [merge.base, merge.ours, merge.theirs, merged.tree].map((tree) =>
    referencesIn(git, tree),
  );
  if (!base || !ours || !theirs || !joined) throw new Error('A side of the merge has no references.');
  const contentOf = (side: ReadonlyMap<string, string>, file: string): File => {
    const blob = side.get(file);
    return blob ? git('cat-file', 'blob', blob) : undefined;
  };
  const changed = (side: ReadonlyMap<string, string>): string[] =>
    [...new Set([...base.keys(), ...side.keys()])].filter((file) => base.get(file) !== side.get(file));
  const [own, main] = [changed(ours), changed(theirs)];
  const files = new Map<string, File>();
  const conflicts = new Set<string>();
  const deleted = new Set<string>();
  for (const file of new Set([...own, ...main])) {
    if (!merged.conflicts.has(`${REFERENCE_FOLDER}/${file}`)) {
      files.set(file, contentOf(joined, file));
      continue;
    }
    const [before, kept, taken] = [base, ours, theirs].map((side) => contentOf(side, file));
    const image =
      before && kept && taken && file.endsWith('.png') ? mergedImage(before, kept, taken) : undefined;
    if (image) files.set(file, image);
    else conflicts.add(nameOf(file));
    if (!kept || !taken) deleted.add(nameOf(file));
  }
  // An image and its text move together: where one conflicts, both start from this branch's version.
  for (const file of new Set([...own, ...main]))
    if (conflicts.has(nameOf(file))) files.set(file, contentOf(ours, file));
  return {
    files,
    conflicts,
    deleted,
    ours: new Set(own.map(nameOf)),
    theirs: new Set(main.map(nameOf)),
    accepted: [ours, theirs, joined],
    joined,
  };
}

/** A text as git leaves it in conflict, without the names behind its markers: each command writes others. */
const unnamed = (text: File): string | undefined =>
  text?.toString('utf8').replace(/^(<{7}|\|{7}|>{7}) .*$/gm, '$1');

/**
 * Refuses a checkout with other conflicts, or with a reference that is neither a side's version nor the
 * merge's: the redraw would take an edit for accepted, or write over it in an open conflict. It answers
 * the references the index holds.
 */
function requireMergedReferences(
  git: Git,
  plan: Plan,
  checkout: ReadonlyMap<string, Buffer>,
): ReadonlySet<string> {
  const staged = new Map<string, string>();
  const unmerged = new Set<string>();
  for (const entry of entriesOf(git('ls-files', '-s', '-z'))) {
    const [, blob = '', stage] = entry.split(/\s/);
    const path = pathOf(entry);
    if (stage !== '0') unmerged.add(path);
    else if (path.startsWith(`${REFERENCE_FOLDER}/`)) staged.set(basename(path), blob);
  }
  const foreign = [...unmerged].filter((path) => !path.startsWith(`${REFERENCE_FOLDER}/`));
  if (foreign.length) throw new Error(`Resolve these conflicts first: ${foreign.join(', ')}.`);
  const edited = [
    ...entriesOf(git('diff', '--name-only', '-z', '--', REFERENCE_FOLDER)),
    ...entriesOf(git('ls-files', '--others', '--exclude-standard', '-z', '--', REFERENCE_FOLDER)),
  ].filter((path) => !unmerged.has(path));
  if (edited.length) throw new Error(`Commit or restore the references you changed first: ${edited[0]}.`);
  const open = new Set([...unmerged].map((path) => basename(path)));
  const contentOf = (blob: string | undefined): File => (blob ? git('cat-file', 'blob', blob) : undefined);
  const resolved = [...open].filter((file) => {
    const found = checkout.get(file);
    // One side's version, taken with the conflict still open, is somebody's choice too.
    const left = contentOf(plan.joined.get(file));
    // Only a text carries git's markers.
    return file.endsWith('.txt') ? unnamed(left) !== unnamed(found) : !same(left, found);
  });
  if (resolved.length)
    throw new Error(
      `These conflicts were already edited: ${resolved.join(', ')}. Stage your version after the redraw; first put git's back with git checkout --merge -- <file>.`,
    );
  const known = [...plan.accepted.flatMap((side) => [...side.keys()]), ...staged.keys()];
  const strangers = [...new Set(known)].filter((file) => {
    const blob = staged.get(file);
    if (open.has(file) || plan.accepted.some((side) => side.get(file) === blob)) return false;
    return !(plan.files.has(file) && same(contentOf(blob), plan.files.get(file)));
  });
  if (strangers.length)
    throw new Error(
      `Neither side of the merge nor the merge itself has these versions: ${strangers.join(', ')}. Restore one side's version first.`,
    );
  return new Set([...staged.keys(), ...open]);
}

/** What a reference's name says without its file type: the image and its text are one reference. */
const nameOf = (file: string): string => file.replace(/-linux\.(png|txt)$/, '');

export type Redraw = {
  /** Every reference main changed for this branch, with the commits that explain it. */
  main: { name: string; over: 'main' | 'both'; commits: string[] }[];
  /** References of this branch that conflict with main's or draw something new: left for a person. */
  inspect: string[];
  /** Those of `inspect` that one side deleted while the other changed them. */
  deleted: string[];
  /** References this branch never changed that draw something new: nothing was written. */
  unexplained: string[];
  /** The report, the references from before the run, and those the run left otherwise. */
  folder: string;
};

/** Where a redraw keeps its report and its copies, relative to the checkout. */
export const redrawFolder = (run: string): string => join(REDRAWS, run);

/**
 * Redraws the references of `repository` after its merge of `main`. `render` is the update run, which
 * rewrites each reference that its page no longer matches; it answers its exit code. The index stays
 * untouched until the run has passed, so an interrupt never closes a conflict. A failed run puts every
 * reference back as it was and throws. Whatever the run left otherwise is kept in the folder first.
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
  const plan = planReferences(git, repository, merge);
  const files = new ReferenceFiles(repository);
  const indexed = requireMergedReferences(git, plan, files.before);
  const listing = (): string => lineOf(git('ls-files', '-s', '--', REFERENCE_FOLDER));
  const listed = listing();
  const folder = redrawFolder(run);
  const keep = (kind: 'before' | 'rendered', kept: ReadonlyMap<string, Buffer>): void => {
    mkdirSync(join(repository, folder, kind), { recursive: true });
    for (const [file, content] of kept) writeFileSync(join(repository, folder, kind, file), content);
  };
  /** Copies every reference that is no longer as it was before the run, and answers all. */
  const keepRendered = (): Map<string, Buffer> => {
    const now = files.read();
    keep('rendered', new Map([...now].filter(([file, content]) => !same(files.before.get(file), content))));
    return now;
  };
  keep('before', files.before);

  let expected: Map<string, Buffer>;
  let rendered: Map<string, Buffer>;
  try {
    for (const [file, content] of plan.files) files.put(file, content);
    expected = files.read();
    const code = await render();
    if (code !== 0) throw new Error(`The update run failed with exit code ${code}`);
    if (listing() !== listed) throw new Error('The index of the references changed during the run');
    rendered = keepRendered();
  } catch (error) {
    keepRendered();
    files.restore(() => true);
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `${reason}. Every reference is back as it was. What the run had left is in ${folder}/rendered.`,
      { cause: error },
    );
  }

  const redrawn = [...new Set([...expected.keys(), ...rendered.keys()])].filter(
    (file) => !same(expected.get(file), rendered.get(file)),
  );
  const names = [...new Set([...redrawn.map(nameOf), ...plan.conflicts])].sort();
  const unexplained = names.filter((name) => !plan.ours.has(name));
  files.restore((file) => unexplained.length > 0 || names.includes(nameOf(file)));
  keep('rendered', new Map([...rendered].filter(([file]) => names.includes(nameOf(file)))));
  // git refuses a path that neither the index nor the checkout holds.
  const written = [...plan.files]
    .filter(([file, content]) => !names.includes(nameOf(file)) && (content || indexed.has(file)))
    .map(([file]) => file);
  if (merge.open && !unexplained.length && written.length)
    git('--literal-pathspecs', 'add', '-A', '--', ...written.map((file) => `${REFERENCE_FOLDER}/${file}`));
  return {
    main: [...plan.theirs]
      .filter((name) => !names.includes(name))
      .sort()
      .map((name) => ({
        name,
        over: plan.ours.has(name) ? 'both' : 'main',
        commits: commitsThatChanged(git, merge, name),
      })),
    inspect: names.filter((name) => plan.ours.has(name)),
    deleted: names.filter((name) => plan.deleted.has(name)),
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
export function redrawReport({ main, inspect, deleted, unexplained, folder }: Redraw): string {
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
      `## Yours to inspect: ${inspect.length}\n\nThis branch changed these references, and main changed the same part or the merged tree draws them differently again. They were not written, and a conflict stays open. Compare each picture in \`${folder}/rendered\` with \`${folder}/before\`. Copy each one you accept into \`${REFERENCE_FOLDER}\`.\n\n${list(
        inspect.map((name) =>
          deleted.includes(name)
            ? `${name}: one side deleted it, the other changed it. Keep it or delete it.`
            : name,
        ),
      )}`,
    );
  return `# Visual references after merging main\n\n${parts.join('\n\n')}\n`;
}
