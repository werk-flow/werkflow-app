import { execFile } from 'node:child_process';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from '../../lib/zod';
import { affectedContracts, type ContractBuild } from '../../lib/testing/selection/contract-comparison';

const run = promisify(execFile);
const BUNDLE = 'tests/ui-contracts/bundle.ts';
const WORKSPACE_PACKAGES = '@werkflow';

/** Writes a commit's files into a new folder, without touching the checkout's index. */
async function checkOut(repository: string, commit: string, tree: string): Promise<void> {
  mkdirSync(tree);
  const { stdout } = await run('git', ['rev-parse', '--absolute-git-dir'], { cwd: repository });
  await run('git', ['read-tree', '--reset', '-u', commit], {
    cwd: tree,
    env: { ...process.env, GIT_DIR: stdout.trim(), GIT_WORK_TREE: tree, GIT_INDEX_FILE: `${tree}.index` },
  });
}

/** The checkout's installed packages, and the tree's own workspace packages. */
function linkPackages(repository: string, tree: string): void {
  const [from, to] = [join(repository, 'node_modules'), join(tree, 'node_modules')];
  mkdirSync(join(to, WORKSPACE_PACKAGES), { recursive: true });
  for (const name of readdirSync(from))
    if (name !== WORKSPACE_PACKAGES) symlinkSync(join(from, name), join(to, name));
  for (const name of readdirSync(join(from, WORKSPACE_PACKAGES))) {
    const link = join(from, WORKSPACE_PACKAGES, name);
    // An absolute link would lead the base's build into the change's packages.
    if (!lstatSync(link).isSymbolicLink() || readlinkSync(link).startsWith('/'))
      throw new Error(`${link} is no relative link to a workspace package.`);
    symlinkSync(readlinkSync(link), join(to, WORKSPACE_PACKAGES, name));
  }
}

/** Builds the contracts of the tree at `root` with its own runner, in a process of its own. */
async function build(root: string, output: string, paths: readonly string[]): Promise<ContractBuild> {
  mkdirSync(output);
  await run(process.execPath, [BUNDLE, output], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
  const json = (file: string): unknown => JSON.parse(readFileSync(join(output, file), 'utf8'));
  return {
    root,
    paths,
    metafile: json('metafile.json'),
    css: readFileSync(join(output, 'app.css'), 'utf8'),
    scanned: z.array(z.string()).parse(json('scanned.json')),
  };
}

async function inTemporaryFolder<Result>(work: (folder: string) => Promise<Result>): Promise<Result> {
  const folder = mkdtempSync(join(tmpdir(), 'werkflow-contract-comparison-'));
  try {
    return await work(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/**
 * The component specs whose inputs differ between `base` and the checkout, each with the first input
 * that does. Undefined when either tree does not build or cannot be read, the temporary folder included, so every selected area
 * then runs whole.
 */
export async function affectedComponentSpecs(
  repository: string,
  base: string,
): Promise<Map<string, string> | undefined> {
  try {
    return await inTemporaryFolder(async (folder) => {
      const list = async (...args: string[]): Promise<string[]> => {
        const { stdout } = await run('git', args, { cwd: repository, maxBuffer: 16 * 1024 * 1024 });
        return stdout.split('\0').filter(Boolean);
      };
      const tree = join(folder, 'base');
      const buildBase = async (): Promise<ContractBuild> => {
        await checkOut(repository, base, tree);
        linkPackages(repository, tree);
        return build(
          tree,
          join(folder, 'base-build'),
          await list('ls-tree', '-r', '-z', '--name-only', base),
        );
      };
      const buildHead = async (): Promise<ContractBuild> =>
        build(repository, join(folder, 'head-build'), await list('ls-files', '-z'));
      const builds = [buildBase(), buildHead()] as const;
      // A build that still runs after the other failed would write into the removed folder.
      await Promise.allSettled(builds);
      return affectedContracts(...(await Promise.all(builds)));
    });
  } catch (error) {
    // -- Undefined runs every spec of the selected areas, so a failed comparison omits none.
    console.warn(
      `[ci-plan] The contract builds could not be compared: ${JSON.stringify(error instanceof Error ? error.message : String(error))}`,
    );
    return undefined;
  }
}
