import { isAbsolute, relative, resolve, sep } from 'node:path';

// Path containment, glob reach and WSL share paths for the read guard (lib/security/boat-key-access.ts).

/** Whether `path` is `folder` or lies inside it. */
export function within(path: string, folder: string): boolean {
  const rest = relative(folder, path);
  return rest === '' || (!rest.startsWith('..') && !isAbsolute(rest));
}

/** The folder a glob's literal prefix names: `~/.config/*` reads under `~/.config`. */
export function globRoot(path: string): string {
  const literal = path.slice(0, path.search(/[*?[]/));
  return literal.endsWith(sep) ? literal.slice(0, -1) || sep : resolve(literal, '..');
}

/**
 * Whether a glob may name `target` or a file inside it: its literal folder lies in the target, or
 * the glob or one of its leading folders matches the target, as `~/.werkflow-*` followed by a file
 * name matches the guarded folder `~/.werkflow-stripe-sandbox`. Like the shell, a wildcard at the
 * start of a name skips a dot file: `cat *` reads no `.env.live-backup`.
 */
export function globReaches(pattern: string, target: string): boolean {
  if (within(globRoot(pattern), target)) return true;
  const parts = pattern.split(sep);
  const names = target.split(sep);
  return (
    parts.length >= names.length &&
    names.every((name, index) => {
      const part = parts[index] ?? '';
      return (
        part === name || (!(name.startsWith('.') && !part.startsWith('.')) && new Bun.Glob(part).match(name))
      );
    })
  );
}

/** A WSL share's path as Windows names it: `\\wsl$\Ubuntu`, `//wsl.localhost/Ubuntu`, `\\?\UNC\wsl$\Ubuntu`. */
const WSL_SHARE = /^(?:\\\\|\/\/)(?:[?.][\\/]UNC[\\/])?wsl(?:\$|\.localhost)[\\/][^\\/]+/i;

/**
 * The Linux path a Windows path into WSL names: `\\wsl.localhost\Ubuntu\home\agent` is `/home/agent`.
 * A Claude session on Windows sends such paths; the guard runs inside WSL. Any other text is unchanged.
 */
export function linuxPath(text: string): string {
  const share = WSL_SHARE.exec(text);
  return share ? `/${text.slice(share[0].length).replaceAll('\\', '/').replace(/^\/+/, '')}` : text;
}
