import { createRequire } from 'node:module';
import ts from 'typescript';
import { z } from 'zod';
import { PHONE_FOLDER, PHONE_WORKSPACE } from './device-selection';

/**
 * What a change of `package.json` or `bun.lock` runs (owner decision D3,
 * werk-flow/werkflow-planning#503), strongest first:
 * - `every-group`: a runtime or Playwright dependency, a package the build or the local stack loads,
 *   or anything the classifier cannot place.
 * - `tooling`: a development tool; the plan runs the affected groups, the runner pilots and one
 *   group of every shard kind, and main's next full run starts at once.
 * - `lint-type`: only lint and type packages, or packages only the phone app installs; Lint, the
 *   static gates and the unit suite run. `workspaceLockChange` selects the phone app's own jobs.
 */
type DependencyEffect = 'every-group' | 'tooling' | 'lint-type';
export type DependencyChange = { effect: DependencyEffect; reason: string };

const STRENGTH: Readonly<Record<DependencyEffect, number>> = { 'every-group': 2, tooling: 1, 'lint-type': 0 };

/** The stronger of the changes; the first of two equal ones. */
const strongest = (changes: readonly DependencyChange[]): DependencyChange | undefined =>
  changes.reduce<DependencyChange | undefined>(
    (best, change) => (!best || STRENGTH[change.effect] > STRENGTH[best.effect] ? change : best),
    undefined,
  );

/**
 * Development packages only Lint, the static gates and unit tests load. dependency-change.test.ts
 * fails when other code imports one, so a package stays here only while that holds.
 */
export const LINT_AND_TYPE_PACKAGES =
  /^(@types\/.+|eslint|eslint-config-.+|eslint-plugin-.+|@eslint\/.+|@eslint-community\/.+|knip|typescript7)$/;
/**
 * Development packages the browser groups, the build or the local stack load. A package counts by
 * each of its names: the one it is installed as, an `npm:` alias's target, and the lock's resolved name.
 */
const RUNTIME_DEVELOPMENT_PACKAGES =
  /^(@playwright\/.+|playwright(-.+)?|@axe-core\/playwright|tailwindcss|@tailwindcss\/.+|supabase)$/;
const RUNTIME_SECTIONS = ['dependencies', 'optionalDependencies', 'peerDependencies'] as const;
const SECTIONS = [...RUNTIME_SECTIONS, 'devDependencies'] as const;

const dependencyMap = z.record(z.string(), z.string()).optional();
const manifestSchema = z.object({
  dependencies: dependencyMap,
  optionalDependencies: dependencyMap,
  peerDependencies: dependencyMap,
  devDependencies: dependencyMap,
});
type Manifest = z.infer<typeof manifestSchema>;

/** What a move of the root package `name` runs, read from both versions of its manifest. */
function rootEffect(name: string, manifests: readonly Manifest[]): DependencyChange {
  if (
    manifests.some((manifest) =>
      RUNTIME_SECTIONS.some((section) => Object.hasOwn(manifest[section] ?? {}, name)),
    )
  )
    return { effect: 'every-group', reason: `runtime dependency ${name}` };
  const aliases = manifests.flatMap((manifest) =>
    SECTIONS.flatMap((section) => /^npm:(@?[^@]+)@/.exec(manifest[section]?.[name] ?? '')?.[1] ?? []),
  );
  if ([name, ...aliases].some((identity) => RUNTIME_DEVELOPMENT_PACKAGES.test(identity)))
    return {
      effect: 'every-group',
      reason: `${name}, which the browser groups, the build or the stack load`,
    };
  if (LINT_AND_TYPE_PACKAGES.test(name))
    return { effect: 'lint-type', reason: `lint or type package ${name}` };
  return { effect: 'tooling', reason: `development tool ${name}` };
}

/** The package names whose entry differs between two dependency maps of each section. */
function changedRoots(before: Manifest, after: Manifest): string[] {
  return [
    ...new Set(
      SECTIONS.flatMap((section) => {
        const [left, right] = [before[section] ?? {}, after[section] ?? {}];
        return [...new Set([...Object.keys(left), ...Object.keys(right)])].filter(
          (name) => left[name] !== right[name],
        );
      }),
    ),
  ];
}

const unreadable = (file: string): DependencyChange => ({
  effect: 'every-group',
  reason: `${file} cannot be read`,
});

const packageJsonSchema = z.record(z.string(), z.unknown());

/**
 * What a `package.json` change runs. A changed dependency counts by its package, a changed script
 * as tooling (CI runs package scripts), any other key as every group: `overrides`,
 * `patchedDependencies`, `imports` and `browserslist` change what the app resolves or builds.
 */
export function packageJsonChange(before: string, after: string): DependencyChange {
  const parse = (text: string) => {
    try {
      const json = packageJsonSchema.safeParse(JSON.parse(text));
      const manifest = manifestSchema.safeParse(json.data);
      return json.success && manifest.success ? { json: json.data, manifest: manifest.data } : undefined;
    } catch {
      // -- The caller treats undefined as unreadable and selects every group.
      return undefined;
    }
  };
  const [left, right] = [parse(before), parse(after)];
  if (!left || !right) return unreadable('package.json');
  const keys = [...new Set([...Object.keys(left.json), ...Object.keys(right.json)])].filter(
    (key) => JSON.stringify(left.json[key]) !== JSON.stringify(right.json[key]),
  );
  const changes = keys.flatMap((key): DependencyChange[] => {
    if (key === 'scripts') return [{ effect: 'tooling', reason: 'package scripts' }];
    if (!SECTIONS.some((section) => section === key))
      return [{ effect: 'every-group', reason: `package.json key ${key}` }];
    return [];
  });
  const roots = changedRoots(left.manifest, right.manifest).map((name) =>
    rootEffect(name, [left.manifest, right.manifest]),
  );
  return withFile('package.json', [...changes, ...roots]);
}

const requirements = z.record(z.string(), z.unknown()).optional();
/**
 * A resolved package: `[name@version, registry, metadata, integrity]`. Another shape could hide what
 * the package installs, so it makes the lock unreadable. The metadata keeps every field, so any
 * change to it, such as `bin`, moves the package.
 */
const packageEntrySchema = z.union([
  z
    .tuple([
      z.string(),
      z.unknown(),
      z.looseObject({
        dependencies: requirements,
        optionalDependencies: requirements,
        peerDependencies: requirements,
      }),
    ])
    .rest(z.unknown()),
  // A workspace package, `name@workspace:<folder>`: its manifest in `workspaces` names what it installs.
  z.tuple([z.string().regex(/@workspace:./)]),
]);
type PackageEntry = z.infer<typeof packageEntrySchema>;
const lockSchema = z.object({
  workspaces: z.record(z.string(), manifestSchema),
  packages: z.record(z.string(), packageEntrySchema),
});
type Lock = z.infer<typeof lockSchema> & { overrides?: Record<string, string> | undefined };

const fieldsSchema = z.record(z.string(), z.unknown());
const without = (fields: Record<string, unknown>, keys: readonly string[]) =>
  Object.fromEntries(Object.entries(fields).filter(([key]) => !keys.includes(key)));

/**
 * `bun.lock` with its `settings`: everything besides the resolved packages and the workspaces'
 * dependency maps, such as `overrides`, `patchedDependencies` and the lock's versions. It is JSON
 * with trailing commas; TypeScript's config reader takes both.
 */
function readLock(text: string): { lock: Lock; settings: string } | undefined {
  const read: { config?: unknown; error?: ts.Diagnostic } = ts.parseConfigFileTextToJson('bun.lock', text);
  const parsed = lockSchema.safeParse(read.config);
  const fields = fieldsSchema.safeParse(read.config);
  const workspaces = z.record(z.string(), fieldsSchema).safeParse(fields.data?.workspaces);
  if (read.error || !parsed.success || !fields.success || !workspaces.success) return undefined;
  const settings = {
    ...without(fields.data, ['packages', 'workspaces']),
    workspaces: Object.fromEntries(
      Object.entries(workspaces.data).map(([name, entry]) => [name, without(entry, SECTIONS)]),
    ),
  };
  return { lock: parsed.data, settings: JSON.stringify(settings) };
}

/** The name a lock entry's package resolved to, without its version. */
const resolvedName = (entry: PackageEntry): string => entry[0].slice(0, entry[0].lastIndexOf('@'));

/** The names a lock entry's package goes by: its key's last segment and its resolved name. */
function packageNames(key: string, entry: PackageEntry | undefined): string[] {
  return [keySegments(key).at(-1) ?? '', entry ? resolvedName(entry) : ''].filter(Boolean);
}

/** A lock key's package names: `@scope/a/b` is `@scope/a` with its nested `b`. */
function keySegments(key: string): string[] {
  const parts = key.split('/');
  const segments: string[] = [];
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index] ?? '';
    segments.push(part.startsWith('@') ? `${part}/${parts[++index] ?? ''}` : part);
  }
  return segments;
}

/** The lock key a dependency `name` of the package at `from` resolves to: its nearest nesting, then the top. */
function resolveKey(lock: Lock, from: string, name: string): string | undefined {
  const segments = keySegments(from);
  for (let depth = segments.length; depth >= 0; depth--) {
    const key = [...segments.slice(0, depth), name].join('/');
    if (lock.packages[key]) return key;
  }
  return undefined;
}

/**
 * Peers a package declares without loading them, by the name it resolved to, never the name it is
 * installed as: the quarantine report's parser declares `eslint`, yet never imports it
 * (node_modules/@typescript-eslint/parser/dist). Every other peer counts as loaded by its declarer.
 */
const UNLOADED_PEERS: Readonly<Record<string, readonly string[]>> = {
  '@typescript-eslint/parser': ['eslint'],
};

/** The folder of a workspace package's lock entry, or undefined for a package from the registry. */
const workspaceFolder = (entry: PackageEntry | undefined): string | undefined =>
  entry && /@workspace:(.+)$/.exec(entry[0])?.[1];

/** What the package of a lock entry installs: its metadata's maps, or a workspace package's manifest. */
function entryRequirements(
  lock: Lock,
  entry: PackageEntry,
): { [section in (typeof RUNTIME_SECTIONS)[number]]?: Record<string, unknown> | undefined } {
  const metadata = entry[2];
  if (metadata) return metadata;
  return lock.workspaces[workspaceFolder(entry) ?? ''] ?? {};
}

const load = createRequire(import.meta.url);

// A missing nested dependency can resolve to an incompatible hoisted development copy.
// Only a matching edge can establish production use. The candidate counts every possible use.
function provesInstall(lock: Lock, key: string, name: string, requirement: unknown): boolean {
  const entry = lock.packages[key];
  const range = lock.overrides?.[name] ?? requirement;
  if (!entry || typeof range !== 'string') return false;
  if (range === 'workspace:*') return resolvedName(entry) === name && Boolean(workspaceFolder(entry));
  const alias = /^npm:(@?[^@]+)@(.+)$/.exec(range);
  const effective = alias?.[2] ?? range;
  // Bun treats registry tags as wildcards. Next's bundled semver rejects unrecognized ranges.
  const semver: unknown = load('next/dist/compiled/semver');
  if (
    !semver ||
    typeof semver !== 'object' ||
    !('satisfies' in semver) ||
    typeof semver.satisfies !== 'function'
  )
    throw new Error('Missing semver parser');
  const version = entry[0].slice(entry[0].lastIndexOf('@') + 1);
  return (
    resolvedName(entry) === (alias?.[1] ?? name) &&
    effective.split('||').every((part) => part.trim()) &&
    semver.satisfies(version, effective) === true
  );
}

/** Every lock key the package at `root` installs, itself and peers included. */
function installedBy(
  lock: Lock,
  root: string,
  purpose: 'selection' | 'candidate' | 'production' = 'selection',
): Set<string> {
  const pending = lock.packages[root] ? [root] : [];
  const seen = new Set<string>();
  for (let key = pending.pop(); key !== undefined; key = pending.pop()) {
    if (seen.has(key)) continue;
    seen.add(key);
    const entry = lock.packages[key];
    if (!entry) continue;
    const { dependencies, optionalDependencies, peerDependencies } = entryRequirements(lock, entry);
    // Selection tests possible users. An optional peer alone cannot prove runtime use in a release.
    const optionalPeers =
      purpose !== 'selection' ? z.array(z.string()).optional().parse(entry[2]?.optionalPeers) : undefined;
    const names = [
      ...Object.keys({ ...dependencies, ...optionalDependencies }),
      ...Object.keys(peerDependencies ?? {}).filter(
        (name) =>
          (purpose !== 'production' || !optionalPeers?.includes(name)) &&
          !UNLOADED_PEERS[resolvedName(entry)]?.includes(name),
      ),
    ];
    for (const name of names) {
      const resolved = resolveKey(lock, key, name);
      if (resolved) {
        const range = dependencies?.[name] ?? optionalDependencies?.[name] ?? peerDependencies?.[name];
        if (purpose !== 'production' || provesInstall(lock, resolved, name, range)) pending.push(resolved);
      } else if (
        purpose !== 'selection' &&
        !Object.hasOwn(optionalDependencies ?? {}, name) &&
        !optionalPeers?.includes(name)
      )
        throw new Error('Unresolved required dependency');
    }
  }
  return seen;
}

/** Which workspaces install each resolved version at runtime. Keep tools separate from app dependencies. */
function releaseTree(text: string, side: 'candidate' | 'production') {
  const config: unknown = Bun.JSONC.parse(text);
  const lock = lockSchema.extend({ lockfileVersion: z.literal(1), overrides: dependencyMap }).parse(config);
  if (!lock.workspaces['']) throw new Error('Missing root workspace');
  const installed = new Map<string, { id: string; runtime: Set<string> }>();
  const workspaces = new Map(
    Object.entries(lock.packages).map(([key, entry]) => [workspaceFolder(entry), key]),
  );
  for (const [folder, manifest] of Object.entries(lock.workspaces)) {
    const parent = folder === '' ? '' : workspaces.get(folder);
    if (parent === undefined) throw new Error('Missing workspace package');
    for (const section of SECTIONS) {
      for (const name of Object.keys(manifest[section] ?? {})) {
        const root = resolveKey(lock, parent, name);
        if (!root) throw new Error('Missing workspace dependency');
        if (side === 'production' && !provesInstall(lock, root, name, manifest[section]?.[name]))
          throw new Error('Incompatible workspace dependency');
        for (const key of installedBy(lock, root, side)) {
          const id = lock.packages[key]?.[0];
          if (!id) throw new Error('Missing dependency');
          const by = side === 'candidate' ? key : id;
          const entry = installed.get(by) ?? { id, runtime: new Set<string>() };
          if (section !== 'devDependencies') entry.runtime.add(folder);
          installed.set(by, entry);
        }
      }
    }
  }
  if (!installed.size) throw new Error('Empty dependency tree');
  return installed;
}

/** A registry advisory applies to the same name@version in both locks. A new runtime use cannot inherit it. */
export function carriedDependencyPaths(candidate: string, production: string): Map<string, string> {
  const live = releaseTree(production, 'production');
  const carried = new Map<string, string>();
  for (const [key, { id, runtime }] of releaseTree(candidate, 'candidate')) {
    const previous = live.get(id);
    if (previous && [...runtime].every((folder) => previous.runtime.has(folder))) carried.set(key, id);
  }
  return carried;
}

/**
 * Why a `bun.lock` change moves what the workspace package `name` installs, or undefined: a moved
 * package of its tree in either version, changed settings such as `overrides`, or a lock that
 * cannot be read or does not hold the workspace.
 */
export function workspaceLockChange(before: string, after: string, name: string): string | undefined {
  const [left, right] = [readLock(before), readLock(after)];
  if (!left || !right) return 'bun.lock cannot be read';
  if (left.settings !== right.settings) return 'bun.lock: its overrides, patches or other settings changed';
  const trees = [installedBy(left.lock, name), installedBy(right.lock, name)];
  if (trees.some((tree) => !tree.size)) return `bun.lock does not hold ${name}`;
  const moved = [...new Set(trees.flatMap((tree) => [...tree]))].find(
    (key) => JSON.stringify(left.lock.packages[key]) !== JSON.stringify(right.lock.packages[key]),
  );
  return moved && `bun.lock: ${moved}`;
}

/** For every lock key, the root packages whose installed tree holds it, peers included. */
function rootsByKey(lock: Lock): Map<string, Set<string>> {
  const owners = new Map<string, Set<string>>();
  const roots = new Set(SECTIONS.flatMap((section) => Object.keys(lock.workspaces['']?.[section] ?? {})));
  for (const root of roots)
    for (const key of installedBy(lock, root)) owners.set(key, (owners.get(key) ?? new Set()).add(root));
  return owners;
}

/** Every lock key a workspace besides the root and the phone app installs, its development packages included. */
function otherWorkspaceKeys(lock: Lock): Set<string> {
  const keys = Object.entries(lock.packages).flatMap(([key, entry]) => {
    const folder = workspaceFolder(entry);
    if (folder === undefined || key === PHONE_WORKSPACE) return [];
    const development = Object.keys(lock.workspaces[folder]?.devDependencies ?? {});
    return [key, ...development.flatMap((name) => resolveKey(lock, key, name) ?? [])];
  });
  return new Set(keys.flatMap((key) => [...installedBy(lock, key)]));
}

/** The phone app's manifest, or undefined when the lock holds no such workspace in its folder. */
const phoneManifest = (lock: Lock): Manifest | undefined =>
  lock.packages[PHONE_WORKSPACE]?.[0] === `${PHONE_WORKSPACE}@workspace:${PHONE_FOLDER}`
    ? lock.workspaces[PHONE_FOLDER]
    : undefined;

/**
 * Whether only the phone app installs the entry at a lock key, in every version of the lock that
 * holds it. Its development packages do not count: `workspaceLockChange` leaves them out, so their
 * move would select no phone job.
 */
function phoneOnly(locks: readonly Lock[]): (key: string) => boolean {
  if (!locks.every(phoneManifest)) return () => false;
  const trees = locks.map((lock) => ({
    lock,
    phone: installedBy(lock, PHONE_WORKSPACE),
    others: [rootsByKey(lock), otherWorkspaceKeys(lock)],
  }));
  return (key) =>
    trees.every(
      ({ lock, phone, others }) =>
        !lock.packages[key] || (phone.has(key) && !others.some((keys) => keys.has(key))),
    );
}

/**
 * What a `bun.lock` change runs: each resolved package that moved counts by the strongest root
 * package that installs it, in either version; type declarations count as lint and types, and a
 * package the browser, the build or the stack load runs every group whichever root installs it. A
 * package only the phone app installs reaches no web group. Changed settings, any other moved package
 * no root installs, a changed workspace other than the root, or a lock that cannot be read run every
 * group; of the phone app's workspace, only its development packages do.
 */
export function lockfileChange(before: string, after: string): DependencyChange {
  const [leftRead, rightRead] = [readLock(before), readLock(after)];
  if (!leftRead || !rightRead) return unreadable('bun.lock');
  const [left, right] = [leftRead.lock, rightRead.lock];
  const workspaces = [...new Set([...Object.keys(left.workspaces), ...Object.keys(right.workspaces)])];
  const phones = [phoneManifest(left), phoneManifest(right)];
  const phoneKeepsTools =
    phones.every(Boolean) &&
    JSON.stringify(phones[0]?.devDependencies) === JSON.stringify(phones[1]?.devDependencies);
  const fallback =
    leftRead.settings !== rightRead.settings
      ? 'its overrides, patches or other settings changed'
      : workspaces.some(
            (name) =>
              name !== '' &&
              !(name === PHONE_FOLDER && phoneKeepsTools) &&
              JSON.stringify(left.workspaces[name]) !== JSON.stringify(right.workspaces[name]),
          )
        ? "a workspace other than the root changed, or the phone app's development packages"
        : undefined;
  const manifests = [left.workspaces[''] ?? {}, right.workspaces[''] ?? {}];
  const roots = changedRoots(manifests[0] ?? {}, manifests[1] ?? {}).map((name) =>
    rootEffect(name, manifests),
  );
  const owners = [rootsByKey(left), rootsByKey(right)];
  const onlyPhoneInstalls = phoneOnly([left, right]);
  const keys = [...new Set([...Object.keys(left.packages), ...Object.keys(right.packages)])];
  const moved = keys
    .filter((key) => JSON.stringify(left.packages[key]) !== JSON.stringify(right.packages[key]))
    .map((key): DependencyChange => {
      const names = [...packageNames(key, left.packages[key]), ...packageNames(key, right.packages[key])];
      // CI reads the hoisted playwright-core by its path (.github/actions/playwright), so a hoisted
      // browser, build or stack package counts for the web even when only the phone app lists it.
      const hoistedForWeb =
        keySegments(key).length === 1 && names.some((name) => RUNTIME_DEVELOPMENT_PACKAGES.test(name));
      if (onlyPhoneInstalls(key) && !hoistedForWeb)
        return { effect: 'lint-type', reason: `${key}, which only the phone app installs` };
      // Type declarations load nowhere at run time, whichever package declares them as a peer.
      const installers = new Set(owners.flatMap((map) => [...(map.get(key) ?? [])]));
      const rootChanges = [...installers].sort().map((name) => rootEffect(name, manifests));
      if (names.some((name) => RUNTIME_DEVELOPMENT_PACKAGES.test(name)))
        return {
          effect: 'every-group',
          reason: `${key}, which the browser groups, the build or the stack load`,
        };
      if (names.every((name) => /^@types\//.test(name)))
        return { effect: 'lint-type', reason: `${key}, type declarations only` };
      if (!installers.size)
        return { effect: 'every-group', reason: `${key}, which no root package installs` };
      const effect = strongest(rootChanges);
      return effect ? { effect: effect.effect, reason: `${key} through ${effect.reason}` } : unreadable(key);
    });
  return withFile('bun.lock', [
    ...(fallback ? [{ effect: 'every-group', reason: fallback } satisfies DependencyChange] : []),
    ...roots,
    ...moved,
  ]);
}

/** The strongest change with its file named; a file that moves no package needs only Lint and the static gates. */
function withFile(file: string, changes: readonly DependencyChange[]): DependencyChange {
  const change = strongest(changes);
  return change
    ? { effect: change.effect, reason: `${file}: ${change.reason}` }
    : { effect: 'lint-type', reason: `${file}: no package moved` };
}
