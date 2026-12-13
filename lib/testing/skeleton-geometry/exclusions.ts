import excludedRoutes from './excluded-routes.json';

/**
 * Exclude a whole route, for every role and tab, until its loading composition is fixed.
 * An entry ending in `/**` also excludes every route below it.
 */
export function skeletonGeometryExcluded(route: string): boolean {
  return excludedRoutes.some((entry) =>
    entry.endsWith('/**')
      ? route === entry.slice(0, -3) || route.startsWith(entry.slice(0, -2))
      : route === entry,
  );
}
