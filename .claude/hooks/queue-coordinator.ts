import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Other checkouts run this hook directly, without the app's dependencies.
let call: unknown;
try {
  call = JSON.parse(await Bun.stdin.text());
} catch {
  // -- An unreadable call has no identifiable destination. Never echo the input.
  process.exit(0);
}

if (
  !call ||
  typeof call !== 'object' ||
  !('tool_name' in call) ||
  typeof call.tool_name !== 'string' ||
  !/^mcp__t3[-_]code__t3_thread_send$/.test(call.tool_name) ||
  !('tool_input' in call)
)
  process.exit(0);

const input = call.tool_input;
if (
  !input ||
  typeof input !== 'object' ||
  !('threadId' in input) ||
  ('mode' in input && input.mode === 'queue')
)
  process.exit(0);

const home = process.env.HOME;
if (!home) process.exit(0);
let coordinator: string;
try {
  coordinator = readFileSync(join(home, 'code/werkflow-planning/ops/coordinator-thread-id'), 'utf8').trim();
} catch {
  // -- The guard is inactive on machines without a readable coordinator ID.
  process.exit(0);
}

if (coordinator && input.threadId === coordinator) {
  console.error('Use t3_thread_send with mode: "queue" to avoid interrupting the coordinator.');
  process.exit(2);
}
