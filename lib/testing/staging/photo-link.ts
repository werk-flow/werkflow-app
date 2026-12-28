import { PHOTO_CASE_STAGES } from '../../photo-cases/stages';
import { uuidSchema } from '../../validation/uuid';
import { z } from '../../zod';
import { StagingFailure } from './runs';

/** Each snapshot holds the five visible counters in stage order. This run has just one case. */
export function checkChart(charts: readonly (readonly number[])[]): void {
  if (charts.length !== PHOTO_CASE_STAGES.length)
    throw new StagingFailure('The chart did not show all five stages.');
  for (const [index, counts] of charts.entries()) {
    if (
      counts.length !== PHOTO_CASE_STAGES.length ||
      counts.some((count, position) => count !== Number(index === position))
    )
      throw new StagingFailure(`The case did not move to ${PHOTO_CASE_STAGES[index]} alone.`);
  }
}

const amount = z.number().int().nonnegative();
const attempt = z.object({
  slot: z.string(),
  run_id: uuidSchema,
  input_tokens: amount,
  cache_read_tokens: amount,
  cache_write_tokens: amount,
  output_tokens: amount,
  cost_micro_usd: amount,
});
type Usage = { calls: number; input_tokens: number; output_tokens: number; usd_cents: number };

function usage(rows: readonly z.output<typeof attempt>[]): Usage {
  let input = 0;
  let output = 0;
  let microUsd = 0;
  for (const row of rows) {
    input += row.input_tokens + row.cache_read_tokens + row.cache_write_tokens;
    output += row.output_tokens;
    microUsd += row.cost_micro_usd;
  }
  return { calls: rows.length, input_tokens: input, output_tokens: output, usd_cents: microUsd / 10_000 };
}

export function caseUsage(slots: readonly string[], attempts: unknown): { photos: Usage[]; total: Usage } {
  const rows = z.array(attempt).parse(attempts);
  const runs = new Set<string>();
  if (!slots.length || rows.some((row) => !slots.includes(row.slot)))
    throw new StagingFailure('Ledger runs do not match the photos of this case.');
  const photos = slots.map((slot) => {
    const calls = rows.filter((row) => row.slot === slot);
    const [first] = calls;
    if (!first || runs.has(first.run_id) || calls.some((row) => row.run_id !== first.run_id))
      throw new StagingFailure('Expected one check per photo.');
    runs.add(first.run_id);
    return usage(calls);
  });
  return { photos, total: usage(rows) };
}
