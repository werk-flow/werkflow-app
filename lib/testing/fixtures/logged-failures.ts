import { spyOn } from 'bun:test';

/** Silences the failure log (`lib/logging.ts`) and keeps its fixed labels, in order. */
export function recordFailureLabels(): string[] {
  const labels: string[] = [];
  spyOn(console, 'error').mockImplementation((label: unknown) => {
    labels.push(String(label));
  });
  return labels;
}
