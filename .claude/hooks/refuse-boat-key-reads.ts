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
 *
 * With `--json` it refuses with Claude Code's deny answer on stdout and exit 0 instead: a Windows
 * session runs it through wsl.exe from Git Bash or PowerShell (lib/security/user-guard-install.ts),
 * and PowerShell may not pass exit 2 on. Any other failure still exits non-zero, which the Windows
 * runner (refuse-boat-key-reads-from-windows.sh) answers with a deny decision too.
 */

/** Refuses the call with the reason and ends the hook. */
function refuse(reason: string): never {
  if (process.argv.includes('--json')) {
    const deny = { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason };
    console.log(JSON.stringify({ hookSpecificOutput: deny }));
    process.exit(0);
  }
  console.error(reason);
  process.exit(2);
}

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
  refuse('Refused: the Boat key guard could not read the call, so it cannot rule out a read of the key.');
}
if (!call || typeof call !== 'object')
  refuse('Refused: the Boat key guard could not read the call, so it cannot rule out a read of the key.');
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
    ? boatKeyCommandRefusal(
        command,
        { ...context, cwd: shellFolder(toolInput, context) },
        toolName === 'PowerShell' ? 'powershell' : 'bash',
      )
    : boatKeyToolRefusal(toolCall, context);
} catch {
  reason = 'Refused: the Boat key guard failed while it read the call, so it cannot rule out a read of the key.';
}
if (reason) refuse(reason);
process.exit(0);
