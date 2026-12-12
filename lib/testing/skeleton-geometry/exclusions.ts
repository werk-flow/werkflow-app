import excludedRoutes from './excluded-routes.json';

/** Exclude the whole route, for every role and tab, until its loading composition is fixed. */
export function skeletonGeometryExcluded(route: string): boolean {
  return excludedRoutes.includes(route);
}
