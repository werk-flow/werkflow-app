import { type CiJob, isDeviceJob } from '../ci/dag';
import { closure, isDocsFile } from './fast-tier';

export const PHONE_FOLDER = 'apps/mobile';
const APP = `${PHONE_FOLDER}/`;
/** The package's name in bun.lock (dependency-change.ts `workspaceLockChange`). */
export const PHONE_WORKSPACE = '@werkflow/mobile';

/** The modules whose imports name the workspace packages the app holds. */
export const deviceGraphRoots = (files: readonly string[]): string[] =>
  files.filter((file) => file.startsWith(APP) && /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));

/**
 * What the device jobs run besides the app: the two workflows that hold them, the job body and its
 * environment steps, the install's linker and the patches of installed packages. No other script of
 * CI changes how the app is built.
 */
const DEVICE_TOOLING =
  /^(\.github\/workflows\/(ci|mobile)\.yml|scripts\/ci\/(job|prepare|run)\.ts|bunfig\.toml|patches\/.+)$/;
const ACTION_FILE = /^\.github\/actions\/([^/]+)\//;

/** The folders of the workspace packages the app imports, directly or through another package; every package beside an unresolved import. */
function packageFolders(graph: ReadonlyMap<string, readonly string[]>): string[] {
  // Only a package import leaves the app: an `@/` import is the app's own source, whatever file of
  // the web app has the same path.
  const imported = deviceGraphRoots([...graph.keys()]).flatMap((file) =>
    (graph.get(file) ?? []).filter((target) => target.startsWith('packages/')),
  );
  const reached = closure(graph, imported);
  if (reached.unresolved) return ['packages/'];
  return [...new Set([...reached.files].flatMap((file) => /^packages\/[^/]+\//.exec(file)?.[0] ?? []))];
}

/**
 * Why a landing builds the phone app and drives it on Android and iOS, or undefined when no change
 * reaches the app. Both platforms always run together. An unreadable diff selects them. The flows
 * talk to a stand-in server (apps/mobile/e2e/stand-in.ts), so no migration, generated type or route
 * handler reaches them: what both sides promise lies in the contracts package, which the app imports.
 */
export function deviceReason(input: {
  graph: ReadonlyMap<string, readonly string[]>;
  /** The files the change touches, or undefined when the diff could not be read. */
  changedFiles: readonly string[] | undefined;
  /** Why bun.lock changes what the app installs (dependency-change.ts `workspaceLockChange`), or undefined. */
  dependency: string | undefined;
  /** The CI jobs that use each composite action (ci-plan.ts `actionJobsOf`). */
  actionJobs: Readonly<Record<string, readonly CiJob[]>>;
}): string | undefined {
  if (input.changedFiles === undefined) return 'The diff against the base could not be read';
  const code = input.changedFiles.filter((file) => !isDocsFile(file));
  const app = code.find((file) => file.startsWith(APP));
  if (app) return `The phone app changed (${app})`;
  const folders = packageFolders(input.graph);
  const shared = code.find((file) => folders.some((folder) => file.startsWith(folder)));
  if (shared) return `A package the phone app imports changed (${shared})`;
  if (input.dependency) return `What the phone app installs changed (${input.dependency})`;
  const tooling = code.find(
    (file) =>
      DEVICE_TOOLING.test(file) ||
      (input.actionJobs[ACTION_FILE.exec(file)?.[1] ?? ''] ?? []).some(isDeviceJob),
  );
  return tooling && `The device jobs or their toolchain changed (${tooling})`;
}
