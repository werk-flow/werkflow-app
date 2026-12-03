import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';

import {
  boatKeyCommandRefusal,
  boatKeyToolRefusal,
  liveBackupsOnDisk,
  shellFolder,
} from '../../lib/security/boat-key-access';
import { shellCommand } from '../../lib/testing/runner/edit-guard';

/**
 * PreToolUse hook for shell, Read, Grep and Glob calls and Codex's view_image, wired in
 * .claude/settings.json and .codex/hooks.json (pinned by lib/testing/runner/guard-wiring.test.ts):
 * exits 2 with the reason when the call would read a workstation secret file
 * that lib/security/boat-key-access.ts guards. It looks on the disk only for a
 * checkout's `.env.live-backup` and where a link points. A call it cannot read is refused.
 */

/** The path with every link resolved, for the hook; undefined for a path that does not exist. */
function realPathOnDisk(path: string): string | undefined {
  try {
    return realpathSync.native(path);
  } catch {
    // best-effort: a path that does not exist links nowhere; the plain path is still checked.
    return undefined;
  }
}

let call: unknown;
try {
  call = JSON.parse(await Bun.stdin.text());
} catch {
  console.error('Refused: the Boat key guard could not read the call, so it cannot rule out a read of the key.');
  process.exit(2);
}
if (!call || typeof call !== 'object') {
  console.error('Refused: the Boat key guard could not read the call, so it cannot rule out a read of the key.');
  process.exit(2);
}
const toolName: unknown = Reflect.get(call, 'tool_name');
const toolInput: unknown = Reflect.get(call, 'tool_input');
const toolCall = { tool_name: toolName, tool_input: toolInput };
const cwd: unknown = Reflect.get(call, 'cwd');
const context = {
  cwd: typeof cwd === 'string' && cwd ? cwd : process.cwd(),
  home: homedir(),
  liveBackupsUnder: liveBackupsOnDisk,
  realPathOf: realPathOnDisk,
};
let reason: string | undefined;
try {
  const command = shellCommand(toolCall);
  reason = command
    ? boatKeyCommandRefusal(command, { ...context, cwd: shellFolder(toolInput, context) })
    : boatKeyToolRefusal(toolCall, context);
} catch {
  reason = 'Refused: the Boat key guard failed while it read the call, so it cannot rule out a read of the key.';
}
if (reason) {
  console.error(reason);
  process.exit(2);
}
process.exit(0);
