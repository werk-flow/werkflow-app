// What a product source is, without the walker's TypeScript parser, so the unit preload can load
// it (lib/testing/runner/repository-listing-guard.ts). A product source is a `.ts` or `.tsx` file
// under app/, components/, hooks/, lib/ or packages/; tests, the test harness under lib/testing/
// and the generated database types are not product code.

export type ProductRoot = 'app' | 'components' | 'hooks' | 'lib' | 'packages';

export const PRODUCT_ROOTS: readonly ProductRoot[] = ['app', 'components', 'hooks', 'lib', 'packages'];
export const EXCLUDED_DIRECTORY = 'lib/testing';
const GENERATED_TYPES = 'packages/database-types/database.types.ts';

/** The root of a path the product walker can return, including paths since deleted. */
export function productSourceRoot(file: string): ProductRoot | undefined {
  if (
    !/\.tsx?$/.test(file) ||
    /\.(?:test|spec)\.tsx?$/.test(file) ||
    file.endsWith('.d.ts') ||
    file === GENERATED_TYPES ||
    file.startsWith(`${EXCLUDED_DIRECTORY}/`) ||
    file.split('/').some((part) => part.startsWith('.') || part === 'node_modules')
  )
    return undefined;
  return PRODUCT_ROOTS.find((root) => file.startsWith(`${root}/`));
}
