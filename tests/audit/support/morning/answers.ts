import type { BrowserContext, Request } from '@playwright/test';

import { judgedWithoutText } from '../../../../lib/testing/load/own-answer';
import type { StepId } from '../../../../lib/testing/load/replay-plan';

type Answered = {
  /** The answer's text; null when only the route's own contract can judge the replay. */
  text: string | null;
  /** Why the browser had no text, and what stands in for it; null for a kept answer. */
  lost: string | null;
};

/** The text of a recorded answer, or of the same request asked again when the page cancelled it. */
export async function answerText(
  context: BrowserContext,
  request: Request,
  entry: { shape: string; step: StepId; path: string; headers: Record<string, string> },
): Promise<Answered> {
  const response = await request.response();
  let reason = request.failure()?.errorText ?? 'no answer';
  try {
    if (response) return { text: await response.text(), lost: null };
  } catch (error) {
    // -- fails closed: the reason is reported, and an answer that nothing else can judge throws below
    reason = request.failure()?.errorText ?? String(error).split('\n')[0] ?? 'unreadable';
  }
  const cancelled = response === null && request.failure() !== null;
  const usual = cancelled || response?.status() === 200;
  const lost = `${entry.step}: ${entry.shape} (${response?.status() ?? 'before any answer'}, ${reason})`;
  const judged = judgedWithoutText({
    ...entry,
    method: request.method(),
    action: 'next-action' in entry.headers,
  });
  if (judged === 'nothing' || !usual)
    throw new Error(`Nothing can judge the replay of an answer the browser did not keep: ${lost}`);
  if (judged === 'contract') return { text: null, lost: `${lost}, judged by its contract` };
  const again = await context.request.get(request.url(), { headers: entry.headers, maxRedirects: 0 });
  if (again.status() !== 200) throw new Error(`Asked again, ${lost} answered ${again.status()}`);
  return { text: await again.text(), lost: `${lost}, asked again` };
}
