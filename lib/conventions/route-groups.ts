import { dirname } from 'node:path';

/**
 * A route file's path without the route groups below the app's own one, so `(app)/auftraege/(uebergabe)/x`
 * and `(app)/auftraege/x` name one route. A group only moves a page out of another route's loading
 * boundary (lib/conventions/route-loading.test.ts); its URL, keys and checks stay the same.
 */
export function withoutInnerGroups(path: string): string {
  return path.replace(/(?<!^app)\/\([^/]+\)/g, '');
}

/** The route a page file under app/(app) or app/(support) draws. */
export const routeOfPage = (file: string): string =>
  withoutInnerGroups(dirname(file).replace(/^app\/\((?:app|support)\)/, ''));
