import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hexSha256 } from './hex-sha256';

export type StartupCategory =
  | 'setup-timeout'
  | 'setup-failure'
  | 'restart'
  | 'missing-dependencies'
  | 'access-refusal'
  | 'spawn-failure'
  | 'spawned'
  | 'child-exit';

/** Record only launcher events. The child owns the protocol, so we never observe readiness. */
export function startupEvidence(
  markers: string,
  launcher: string,
  started: number,
): (category: StartupCategory) => void {
  let revision: string | undefined;
  try {
    if (lstatSync(launcher).isFile()) revision = hexSha256(readFileSync(launcher));
  } catch {
    // best-effort: a checkout update can remove the source after Bun loads it.
  }
  return (category) => {
    try {
      const folder = lstatSync(markers, { throwIfNoEntry: false });
      if (!folder) mkdirSync(markers, { mode: 0o700 });
      else if (!folder.isDirectory() || folder.uid !== process.getuid?.() || folder.mode & 0o022) return;

      const setup =
        ['failed', 'done', 'running'].find((state) =>
          lstatSync(join(markers, 'setup-' + state), { throwIfNoEntry: false }),
        ) ?? 'none';
      const event = {
        utc: new Date().toISOString(),
        revision,
        setup,
        elapsedMs: Math.round(performance.now() - started),
        category,
      };

      // Rotate fixed names without reading old contents or opening an existing file for writing.
      const slot = (index: number) => join(markers, `supabase-mcp.${index}.json`);
      const oldest = 7;
      const occupied: number[] = [];
      for (let index = oldest; index >= 0; index--) {
        const file = lstatSync(slot(index), { throwIfNoEntry: false });
        if (!file) continue;
        if (!file.isFile() || file.nlink !== 1 || file.uid !== process.getuid?.() || file.mode & 0o077)
          return;
        if (index < oldest) occupied.push(index);
      }
      for (const index of occupied) renameSync(slot(index), slot(index + 1));
      writeFileSync(slot(0), JSON.stringify(event) + '\n', { flag: 'wx', mode: 0o600 });
    } catch {
      // best-effort: storage failure must leave the launch and both MCP streams alone.
    }
  };
}
