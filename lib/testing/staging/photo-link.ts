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

/** start_photo_check reserves one run per photo. The journey records their ids in upload order. */
export function caseUsage(runIds: readonly string[], attempts: unknown): { photos: Usage[]; total: Usage } {
  const rows = z.array(attempt).parse(attempts);
  const runs = new Set(rows.map((row) => row.run_id));
  if (!runs.size || runs.size !== runIds.length || !runIds.every((id) => runs.delete(id)))
    throw new StagingFailure('Ledger runs do not match the photos of this case.');
  return {
    photos: runIds.map((id) => usage(rows.filter((row) => row.run_id === id))),
    total: usage(rows),
  };
}
