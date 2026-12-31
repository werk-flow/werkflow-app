import { listEntries } from './publication/shrink-only-lists';

// A new journey's first click count joins the references freely (lib/testing/publication/shrink-only-lists.ts,
// `firstCountJoins`), so a journey under a new name could raise its count. What stays the same under any name is
// the flow of docs/product/user-flow-catalog.md a journey measures. This module follows each flow from the
// journeys of the publication base to today's.

/** A journey's click reference and the catalog flows it measures, by its id. */
export type MeasuredJourneys = ReadonlyMap<
  string,
  { readonly clicks: number; readonly flows: readonly string[] }
>;

/** The journeys in one version of journeys.ts and journey-clicks.json; a journey without a count fails. */
export function measuredJourneys(journeysSource: string, clicksJson: string): MeasuredJourneys {
  const list = {
    id: 'journeys',
    file: 'lib/testing/journeys.ts',
    extract: { kind: 'variable', name: 'JOURNEYS' },
  } as const;
  const clicks = listEntries(
    { id: 'clicks', file: 'lib/testing/journey-clicks.json', extract: { kind: 'json', path: [] } },
    clicksJson,
  );
  const flows = new Map<string, string[]>();
  for (const key of listEntries(list, journeysSource)?.keys() ?? []) {
    const id = key.split('#')[0] ?? '';
    const flow = /\.catalogFlows#([^#]+)$/.exec(key)?.[1];
    flows.set(id, [...(flows.get(id) ?? []), ...(flow ? [flow] : [])]);
  }
  if (!flows.size) throw new Error('JOURNEYS cannot be read, so no journey can be followed.');
  return new Map(
    [...flows].map(([id, measured]) => {
      const count = clicks?.get(id);
      if (typeof count !== 'number' || !measured.length)
        throw new Error(`${id} has no click reference or no catalog flow.`);
      return [id, { clicks: count, flows: measured }];
    }),
  );
}

/**
 * What a change does to a flow the base's journeys measured and the catalog still holds: a new journey that
 * takes it over counts no more clicks than the one that gave it up, and a journey that leaves hands each of its
 * flows to a new one.
 */
export function successorProblems(
  base: MeasuredJourneys,
  current: MeasuredJourneys,
  catalog: ReadonlySet<string>,
): string[] {
  const joined = [...current].filter(([id]) => !base.has(id));
  return [...base].flatMap(([id, { clicks, flows }]) =>
    flows
      .filter((flow) => catalog.has(flow) && !current.get(id)?.flows.includes(flow))
      .flatMap((flow) => {
        const successors = joined.filter(([, journey]) => journey.flows.includes(flow));
        if (!successors.length && !current.has(id))
          return [`${id} left, but the catalog still holds its flow ${flow} and no new journey measures it`];
        return successors
          .filter(([, journey]) => journey.clicks > clicks)
          .map(
            ([successor, journey]) =>
              `${successor} takes over ${flow} from ${id} with ${journey.clicks} clicks instead of ${clicks}`,
          );
      }),
  );
}
