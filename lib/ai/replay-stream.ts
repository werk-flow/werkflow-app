import type { StreamPart } from '@/lib/ai/replay-thinking';

/** The parts as a stream; a paced one waits between parts and stops when the request is aborted. */
export function replayStream(
  parts: StreamPart[],
  paceMs: number,
  signal: AbortSignal | undefined,
): ReadableStream<StreamPart> {
  if (paceMs === 0)
    return new ReadableStream<StreamPart>({
      start(controller) {
        for (const part of parts) controller.enqueue(part);
        controller.close();
      },
    });
  let next = 0;
  return new ReadableStream<StreamPart>({
    async pull(controller) {
      await new Promise((resolve) => setTimeout(resolve, next === 0 ? 0 : paceMs));
      if (signal?.aborted) return controller.error(signal.reason);
      const part = parts[next];
      next += 1;
      if (part) controller.enqueue(part);
      else controller.close();
    },
  });
}
