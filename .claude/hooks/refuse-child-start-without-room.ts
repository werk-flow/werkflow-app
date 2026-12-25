import { childStartRefusal, startsCodexHere, thisEnvironmentId } from '../../lib/testing/runner/child-start';
import { codexLimitRefusal, readCodexLimits } from '../../lib/testing/runner/codex-limit';
import { measuredAdmission } from '../../lib/testing/runner/machine-room';

/**
 * PreToolUse hook for T3 Code's thread-start tools, wired in
 * .claude/settings.json and .codex/hooks.json (pinned by
 * lib/testing/runner/guard-wiring.test.ts): exits 2 with the numbers and the
 * ways on when the call starts a thread on this machine without room for it
 * (lib/testing/runner/child-start.ts). A call it cannot read is refused, and
 * so is every local start on a machine it cannot measure. Without this
 * machine's own environment id, every start counts as local. It also refuses a
 * start on this machine's Codex account while that is at its usage limit
 * (lib/testing/runner/codex-limit.ts).
 */
let call: unknown;
try {
  call = JSON.parse(await Bun.stdin.text());
} catch {
  call = undefined;
}
const here = thisEnvironmentId(process.env);
const reason =
  (startsCodexHere(call, here) ? codexLimitRefusal(await readCodexLimits()) : undefined) ??
  childStartRefusal(call, (threads) => measuredAdmission('thread', process.env, threads), here);
if (reason) {
  console.error(reason);
  process.exit(2);
}
process.exit(0);
