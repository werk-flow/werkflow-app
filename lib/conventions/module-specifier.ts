import { createRequire } from 'node:module';
import { posix, relative, resolve } from 'node:path';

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

/** The repository-relative source path a workspace export names, or null if it does not resolve. */
export function resolveWorkspaceSpecifier(root: string, fromFile: string, specifier: string): string | null {
  try {
    const target = relative(root, createRequire(resolve(root, fromFile)).resolve(specifier));
    return target.startsWith('packages/') ? target : null;
  } catch {
    // An unresolved package stays external so callers can decide how to handle it.
    return null;
  }
}

/** The repository files an import in `file`, a repository path, can name. */
export function importedFiles(file: string, text: string): string[] {
  return specifiedFiles(
    file,
    [...text.matchAll(SPECIFIER)].flatMap(([, specifier]) => specifier ?? []),
  );
}

/** The repository files the module specifiers of `file` can name. */
export function specifiedFiles(file: string, specifiers: readonly string[], root?: string): string[] {
  return specifiers.flatMap((specifier) => {
    if (root !== undefined && specifier.startsWith('@werkflow/'))
      return resolveWorkspaceSpecifier(root, file, specifier) ?? [];
    const path = resolveSpecifier(file, specifier);
    if (path === null) return [];
    return SOURCE.test(path) ? [path] : EXTENSIONS.map((extension) => path + extension);
  });
}

const transpilers = {
  ts: new Bun.Transpiler({ loader: 'ts' }),
  tsx: new Bun.Transpiler({ loader: 'tsx' }),
  js: new Bun.Transpiler({ loader: 'js' }),
};

/**
 * The repository files the code of `file` imports, statically, dynamically or by `require`: unlike
 * importedFiles, an import a string or a comment only spells is none.
 */
export function codeImportedFiles(
  file: string,
  text: string,
  root: string = resolve(import.meta.dir, '../..'),
): string[] {
  const transpiler = file.endsWith('.tsx')
    ? transpilers.tsx
    : /\.[cm]?js$/.test(file)
      ? transpilers.js
      : transpilers.ts;
  // A script's shebang line is no code the transpiler parses.
  const code = text.replace(/^#![^\n]*/, '');
  return specifiedFiles(
    file,
    transpiler.scanImports(code).map(({ path }) => path),
    root,
  );
}
