import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { withoutInnerGroups } from '../../conventions/route-groups';
import { SKELETON_ROUND_PARTS } from '../skeleton-geometry/rounds';
import { SURFACE_GROUPS, surfaceTests, surfaceTargets } from './surface-groups';

/**
 * The product files each layout sweep `audit:layout:<area>` renders, so a change plan selects
 * the sweeps a changed page, tab or dialog can break (decision 0007, amendment 2026-11-12). A
 * sweep's roots are the page and loading files of the routes it audits and the component of each
 * dialog it opens (dialog-inventory.ts); its files are what those roots import, followed through
 * app/, components/ and hooks/ only, since the data layer under lib/ draws nothing.
 */
const RENDERED = /^(?:app|components|hooks)\//;

/**
 * A file that more sweeps than this render is a shared control or shell, such as a button or the
 * page header: it selects no sweep in a change plan, and the nightly full run checks it. A root
 * always selects its own sweeps, however many share it.
 */
export const SHARED_SURFACE_LIMIT = 5;

/** The page and skeleton files of the app and of support's area by their route; a route group is no part of a route. */
export function routeFiles(repositoryRoot: string): Map<string, string[]> {
  const files = new Map<string, string[]>();
  for (const area of ['app/(app)', 'app/(support)'])
    for (const name of readdirSync(join(repositoryRoot, area), { recursive: true, encoding: 'utf8' })) {
      const file = name.replaceAll('\\', '/');
      if (!/(?:^|\/)(?:page|loading)\.tsx$/.test(file)) continue;
      const route = withoutInnerGroups(dirname(`/${file}`));
      files.set(route, [...(files.get(route) ?? []), `${area}/${file}`]);
    }
  return files;
}

/** Each sweep's roots: the files of the routes whose view or tabs it audits, and its dialogs' components. */
export function surfaceRoots(repositoryRoot: string): Map<string, string[]> {
  const files = routeFiles(repositoryRoot);
  return new Map(
    SURFACE_GROUPS.map((group) => {
      const roots = new Set<string>();
      for (const piece of surfaceTests(group)) {
        if (piece.defaultView) for (const file of files.get(piece.route) ?? []) roots.add(file);
        for (const dialog of piece.dialogs) roots.add(dialog.key.slice(0, dialog.key.indexOf('#')));
      }
      return [`audit:layout:${group}`, [...roots].sort()];
    }),
  );
}

/**
 * The files each sweep renders, without the shared ones: a changed file in a sweep's list selects
 * that sweep. `graph` is the repository's import graph (group-evidence.ts `sourceImportGraph`).
 */
export function renderedSurfaceFiles(
  graph: ReadonlyMap<string, readonly string[]>,
  roots: ReadonlyMap<string, readonly string[]>,
): Map<string, string[]> {
  const closures = new Map(
    [...roots].map(([group, files]) => {
      const reached = new Set<string>();
      const pending = [...files];
      while (pending.length) {
        const file = pending.pop();
        if (file === undefined || reached.has(file) || !RENDERED.test(file)) continue;
        reached.add(file);
        pending.push(...(graph.get(file) ?? []));
      }
      return [group, reached] as const;
    }),
  );
  const sweepsOf = new Map<string, number>();
  for (const reached of closures.values())
    for (const file of reached) sweepsOf.set(file, (sweepsOf.get(file) ?? 0) + 1);
  return new Map(
    [...closures].flatMap(([group, reached]) => {
      const own = new Set(roots.get(group));
      const rendered = [...reached]
        .filter((file) => own.has(file) || (sweepsOf.get(file) ?? 0) <= SHARED_SURFACE_LIMIT)
        .sort();
      const area = SURFACE_GROUPS.find((area) => group === `audit:layout:${area}`);
      return [
        [group, rendered],
        ...(area && surfaceTargets(area).length
          ? Array.from({ length: SKELETON_ROUND_PARTS[area] ?? 1 }, (_, part): [string, string[]] => [
              `audit:layout:skeletons:${area}${part ? `-${part + 1}` : ''}`,
              rendered,
            ])
          : []),
      ] satisfies [string, string[]][];
    }),
  );
}
