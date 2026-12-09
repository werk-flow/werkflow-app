import { posix } from 'node:path';

const EXTENSIONS = ['.ts', '.tsx', '.mjs', '/index.ts', '/index.tsx', '/index.mjs'];
const SOURCE = /\.(?:ts|tsx|mjs)$/;
/**
 * A module specifier after `from`, `import` or `require(`. Text that only looks like one, in a string
 * or a comment, adds an import, which reaches more, never less; and it reads far faster than a parse.
 */
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"\n]+)['"]/g;

/** The repository path (without extension) an `@/` or relative specifier names, or null for a package. */
export function resolveSpecifier(fromFile: string, specifier: string): string | null {
  if (specifier.startsWith('@/')) return specifier.slice(2);
  if (specifier.startsWith('.')) return posix.normalize(posix.join(posix.dirname(fromFile), specifier));
  return null;
}

/** The repository files an import in `file`, a repository path, can name. */
export function importedFiles(file: string, text: string): string[] {
  return [...text.matchAll(SPECIFIER)].flatMap(([, specifier]) => {
    const path = specifier === undefined ? null : resolveSpecifier(file, specifier);
    if (path === null) return [];
    return SOURCE.test(path) ? [path] : EXTENSIONS.map((extension) => path + extension);
  });
}
