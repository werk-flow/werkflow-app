import { pace } from './pace';

// A measured value that could not be read is a result with a reason, never the end of the run: under
// load, a query that times out is what the measurement looks for (werk-flow/werkflow-planning#1225).

/** A value, or why there is none. */
export type Side<Value> = { value: Value } | { missing: string };

/** Runs `act` for at most `limitMs`; its failure or its lateness becomes the reason. */
export async function sideValue<Value>(act: () => Promise<Value>, limitMs = 20_000): Promise<Side<Value>> {
  const settled = new AbortController();
  const missing = { missing: `not there after ${limitMs / 1_000} s` };
  const late = pace(limitMs, settled.signal).then(
    () => missing,
    () => missing,
  );
  try {
    return await Promise.race([act().then((value) => ({ value })), late]);
  } catch (error) {
    // -- fails open on purpose: the reason stands in the report in the value's place
    return { missing: reasonOf(error) };
  } finally {
    settled.abort();
  }
}

export const reasonOf = (error: unknown): string =>
  (String(error).split('\n')[0] ?? 'unknown').replaceAll('|', '/').slice(0, 200);

/** The value, or its reason as an error: for a value that is made of another. */
export function there<Value>(side: Side<Value>): Value {
  if ('missing' in side) throw new Error(side.missing);
  return side.value;
}

/** The values that are there, and the reasons of the others. */
export function parted<Value>(sides: readonly Side<Value>[]): { values: Value[]; reasons: string[] } {
  return {
    values: sides.flatMap((side) => ('value' in side ? [side.value] : [])),
    reasons: sides.flatMap((side) => ('missing' in side ? [side.missing] : [])),
  };
}
