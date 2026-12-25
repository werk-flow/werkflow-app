import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Admission, Environment } from './machine-room';

/**
 * The rule of the child-start guard (.claude/hooks/refuse-child-start-without-room.ts):
 * a lead starts a thread on its own machine only while the machine has room for
 * it (machine-room.ts). Owner decision 19 set no fixed number of child threads,
 * and on 2026-11-11 nothing looked before the 18th started
 * (werk-flow/werkflow-planning#294).
 *
 * A thread placed on another machine passes: this guard measures only the
 * machine it runs on, and the target's own setup and heavy gates still hold.
 * A call that names this machine's own environment runs here, as T3 routes it,
 * and is measured. Native subagents run inside the lead's process and pass no gate.
 */

/** T3 Code's tools that start a thread, as both agent tools name them after `mcp__<server>__`. */
const THREAD_STARTS = /^mcp__.+__(delegate_task|t3_thread_launch|create_threads)$/;

const field = (value: unknown, key: string): unknown =>
  value && typeof value === 'object' ? Reflect.get(value, key) : undefined;

/**
 * This machine's T3 environment id, from the file the T3 server keeps under its
 * data directory (`T3CODE_HOME`, by default ~/.t3), or undefined when it cannot
 * be read. T3 runs a call that names this id here.
 */
export function thisEnvironmentId(environment: Environment): string | undefined {
  const home = environment.T3CODE_HOME || join(homedir(), '.t3');
  try {
    return readFileSync(join(home, 'userdata', 'environment-id'), 'utf8').trim() || undefined;
  } catch {
    // -- Without a local environment id every named environment is conservatively measured as local.
    return undefined;
  }
}

/**
 * A thread stays on this machine unless the call names another machine's
 * environment. Without this machine's own id (`here`), every named environment
 * counts as this one: a remote start then pays one local measurement.
 */
const isLocal = (environmentId: unknown, here: string | undefined): boolean =>
  typeof environmentId !== 'string' || environmentId === '' || here === undefined || environmentId === here;

/**
 * How many threads a tool call starts on this machine, or undefined when the
 * named tool starts none. `delegate_task` and each entry of `create_threads`
 * place a thread with `target.environmentId`, `t3_thread_launch` with `environmentId`.
 * `here` is this machine's environment id, or undefined when it cannot be read.
 */
export function localThreadStarts(
  toolName: string,
  input: unknown,
  here: string | undefined,
): number | undefined {
  const tool = THREAD_STARTS.exec(toolName)?.[1];
  if (!tool) return undefined;
  if (tool === 't3_thread_launch') return isLocal(field(input, 'environmentId'), here) ? 1 : 0;
  if (tool === 'delegate_task') return isLocal(field(field(input, 'target'), 'environmentId'), here) ? 1 : 0;
  const threads = field(input, 'threads');
  // A call the guard cannot read is judged as one local thread.
  if (!Array.isArray(threads)) return 1;
  return threads.filter((thread) => isLocal(field(field(thread, 'target'), 'environmentId'), here)).length;
}

/**
 * Whether a tool call starts a thread on this machine's own Codex account, T3's instance `codex`.
 * Unlike the room rule, a named environment counts only when it is known to be this one: another
 * machine may use another account.
 */
export function startsCodexHere(call: unknown, here: string | undefined): boolean {
  const onCodexHere = (environmentId: unknown, instance: unknown) =>
    instance === 'codex' && (!environmentId || environmentId === here);
  const input = field(call, 'tool_input');
  if (THREAD_STARTS.exec(String(field(call, 'tool_name')))?.[1] === 't3_thread_launch')
    return onCodexHere(field(input, 'environmentId'), field(field(input, 'modelSelection'), 'instanceId'));
  const threads = field(input, 'threads');
  return (Array.isArray(threads) ? threads : [input]).some((thread) => {
    const target = field(thread, 'target');
    return onCodexHere(field(target, 'environmentId'), field(target, 'providerInstanceId'));
  });
}

/**
 * The refusal of a tool call that starts threads on a machine without room for
 * them, with the numbers and the ways on, or undefined. `call` is the hook's
 * payload as it arrived; `measure` answers for the number of threads the call
 * starts here; `here` is this machine's environment id (localThreadStarts). A payload that names no tool is refused: the hook runs only
 * before a thread start, so one it cannot read may be one.
 */
export function childStartRefusal(
  call: unknown,
  measure: (threads: number) => Admission,
  here: string | undefined,
): string | undefined {
  const toolName = field(call, 'tool_name');
  if (typeof toolName !== 'string' || toolName === '')
    return 'Refused: the child-start guard could not read the tool call, so it cannot tell whether this machine has room.';
  const threads = localThreadStarts(toolName, field(call, 'tool_input'), here);
  if (!threads) return undefined;
  const verdict = measure(threads);
  if (verdict.admitted) return undefined;
  const what = threads === 1 ? 'a thread' : `${threads} threads`;
  const elsewhere =
    'place it on a linked machine: `t3_environment_links` lists them, then pass `target.environmentId` (`environmentId` for `t3_thread_launch`)';
  if (verdict.unwatched)
    return `Refused: this machine cannot start ${what}. ${verdict.reason} Until then, ${elsewhere}.`;
  return [
    `Refused: this machine has no room to start ${what}. ${verdict.reason}`,
    `Two ways on: ${elsewhere}; or run \`bun run room --wait thread\`, which returns once this machine has room for one, and start it then.`,
    ...(threads === 1 ? [] : ['Several threads fit sooner one at a time.']),
  ].join(' ');
}
