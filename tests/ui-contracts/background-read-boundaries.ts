// Isolated stand-in for `@/lib/data/background-read-client`: the stand-ins own
// the reads their components perform; any other kind is a contract violation.
import type { BackgroundReadKind } from '@/lib/data/background-reads';

type Answer = (input: unknown, signal?: AbortSignal) => unknown;

const answers = new Map<string, Answer>();
let everyRead: ((kind: string, input: unknown) => unknown) | null = null;

/**
 * Answers these kinds while the calling stand-in is part of the open fixture. The build adds the
 * stand-in to each fixture whose code names one of its kinds (bundle.ts), so no fixture lists them.
 */
export function answerReads(own: Partial<Record<BackgroundReadKind, Answer>>): void {
  for (const [kind, answer] of Object.entries(own)) answers.set(kind, answer);
}

/** Answers each read of the open fixture, in place of the stand-ins. */
export function answerEveryRead(answer: (kind: string, input: unknown) => unknown): void {
  everyRead = answer;
}

export function unexpectedRead(kind: string, input: unknown): never {
  throw new Error(`Unexpected background read in the UI fixture: ${kind} ${JSON.stringify(input)}`);
}

export async function readInBackground(kind: string, input: unknown, signal?: AbortSignal): Promise<unknown> {
  if (everyRead) return everyRead(kind, input);
  const answer = answers.get(kind);
  return answer ? answer(input, signal) : unexpectedRead(kind, input);
}
