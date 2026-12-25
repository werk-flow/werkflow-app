import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { z } from '../../zod';

/**
 * The second rule of the child-start guard: no thread starts on this machine's Codex account while
 * that account is at its usage limit. T3 Code reports no error there: it holds the thread in
 * `starting` until the reset, and the lead waits for a review that never began
 * (werk-flow/werkflow-planning#1274, about 22 hours in three days).
 *
 * Codex itself answers, live and without using the account, so a limit that ended early never blocks.
 */

const windowSchema = z.object({ usedPercent: z.number(), resetsAt: z.number().nullish() }).nullish();
const answerSchema = z.object({
  ordinaryUsageAllowed: z.boolean(),
  rateLimits: z.object({ primary: windowSchema, secondary: windowSchema }),
});

/** A line of the app server's JSON-RPC stream; it carries notifications without an id too. */
const replySchema = z
  .string()
  .transform((line, context): unknown => {
    try {
      return JSON.parse(line);
    } catch {
      context.addIssue({ code: 'custom', message: 'not JSON' });
      return z.NEVER;
    }
  })
  .pipe(z.object({ id: z.number(), result: z.unknown() }));

/** The refusal while `answer`, Codex's reply to `account/rateLimits/read`, says the account is used up. */
export function codexLimitRefusal(answer: unknown): string | undefined {
  const limits = answerSchema.safeParse(answer);
  if (!limits.success || limits.data.ordinaryUsageAllowed) return undefined;
  const { primary, secondary } = limits.data.rateLimits;
  const resets = [primary, secondary].flatMap((window) =>
    window?.resetsAt && window.usedPercent >= 100 ? [window.resetsAt] : [],
  );
  const until = resets.length ? ` until ${new Date(Math.max(...resets) * 1000).toISOString()}` : '';
  return `Refused: this machine's Codex account is at its usage limit${until}. T3 would hold the thread in \`starting\` until then, without an error. Follow "At a Codex usage limit" in ops/models.md of werk-flow/werkflow-planning.`;
}

/**
 * Codex's reply to `account/rateLimits/read`, or undefined when it gives none in time. A start then
 * passes: a missing answer is no limit. The deadline leaves the hook's 30 seconds room for the two
 * 10-second deadlines of the room measurement (machine-room.ts).
 */
export function readCodexLimits(command = 'codex', milliseconds = 5_000): Promise<unknown> {
  return new Promise((resolve) => {
    const server = spawn(command, ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'] });
    const finish = (answer?: unknown) => {
      clearTimeout(timer);
      server.kill();
      resolve(answer);
    };
    const timer = setTimeout(finish, milliseconds);
    const send = (message: object) => server.stdin.write(`${JSON.stringify(message)}\n`);
    server.on('error', () => finish());
    server.on('exit', () => finish());
    server.stdin.on('error', () => finish());
    createInterface({ input: server.stdout }).on('line', (line) => {
      const message = replySchema.safeParse(line);
      if (!message.success) return;
      if (message.data.id === 1) {
        send({ method: 'initialized' });
        send({ id: 2, method: 'account/rateLimits/read' });
      } else if (message.data.id === 2) finish(message.data.result);
    });
    send({
      id: 1,
      method: 'initialize',
      params: { clientInfo: { name: 'werkflow-child-start', version: '1' } },
    });
  });
}
