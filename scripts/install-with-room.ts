import { BUN_INSTALL_COMMANDS } from '../lib/testing/runner/heavy-command';
import { installWithRoom } from '../lib/testing/runner/setup-turn';

// No arguments means the same frozen install as worktree setup.
const args = process.argv.slice(2);
if (args[0] === '--lockfile-only') args.unshift('install');
if (args.length && !BUN_INSTALL_COMMANDS.has(args[0] ?? '')) {
  console.error(
    'Usage: bun scripts/install-with-room.ts [--lockfile-only | install | ci | add | remove | update] [arguments...]',
  );
  process.exit(2);
}
process.exitCode = await installWithRoom(
  process.cwd(),
  (waiting) => {
    if (waiting) console.log(`[install] waits: ${waiting.reason}`);
  },
  undefined,
  args.length ? args : undefined,
);
