export type SkeletonBaseline = { keys: readonly string[]; mayAppear: readonly string[] };
export type SkeletonMeasurement = { key: string; breaches: readonly string[]; mayAppear: readonly string[] };

/** Optional exceptions need an actual server-boundary witness; every other baseline key is exact. */
export function baselineFailures(
  measurement: SkeletonMeasurement,
  baseline: SkeletonBaseline,
): { unknown: string[]; missing: string[]; unprovenOptional: string[] } {
  if (
    baseline.mayAppear.some((key) => !baseline.keys.includes(key)) ||
    measurement.mayAppear.some((key) => !measurement.breaches.includes(key))
  )
    throw new Error('Optional geometry keys must be a subset of the recorded keys.');
  return {
    unknown: measurement.breaches.filter((key) => !baseline.keys.includes(key)),
    missing: baseline.keys.filter(
      (key) =>
        key.startsWith(measurement.key) &&
        !baseline.mayAppear.includes(key) &&
        !measurement.breaches.includes(key),
    ),
    unprovenOptional: measurement.breaches.filter(
      (key) => baseline.mayAppear.includes(key) && !measurement.mayAppear.includes(key),
    ),
  };
}
