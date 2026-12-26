import { heavyCommandRefusal, refusalInWsl } from '../../lib/testing/runner/heavy-command';
import { shellCommand } from '../../lib/testing/runner/edit-guard';

/**
 * PreToolUse hook for shell calls, wired in .claude/settings.json and
 * .codex/hooks.json (pinned by lib/testing/runner/guard-wiring.test.ts): exits 2
 * with the reason and the sanctioned command when the call runs a
 * whole-repository tsc, a type-aware eslint, `next build` or a speech-to-text model outside a
 * heavy slot (lib/testing/runner/heavy-command.ts). On Windows it also asks the hook in WSL.
 *
 * Threat model: the hook stops habit, not deliberate evasion. A call it cannot
 * read passes, as in the delete guard: it guards the machine's load, not a secret.
 */
const input = await Bun.stdin.text();
let call: unknown;
try {
  call = JSON.parse(input);
} catch {
  // -- This load guard accepts unreadable tool envelopes, as its threat model states.
  process.exit(0);
}
if (!call || typeof call !== 'object') process.exit(0);
const command = shellCommand({ tool_name: Reflect.get(call, 'tool_name'), tool_input: Reflect.get(call, 'tool_input') });
const cwd: unknown = Reflect.get(call, 'cwd');
const reason = command
  ? (heavyCommandRefusal(command, typeof cwd === 'string' && cwd ? cwd : process.cwd()) ??
    (process.platform === 'win32' ? refusalInWsl(command, input) : undefined))
  : undefined;
if (reason) {
  console.error(reason);
  process.exit(2);
}
process.exit(0);
