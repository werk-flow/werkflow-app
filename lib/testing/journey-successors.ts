import { z } from 'zod';
import { variableValue } from './publication/shrink-only-lists';

// A new journey's first click count joins the references freely (lib/testing/publication/shrink-only-lists.ts,
// `firstCountJoins`), so a journey under a new name could raise its count. What stays the same under any name is
// the flow of docs/product/user-flow-catalog.md a journey measures. This module follows each flow from the
// journeys of the publication base to today's.

/** A journey's click reference and the catalog flows it measures, by its id. */
export type MeasuredJourneys = ReadonlyMap<
  string,
  { readonly clicks: number; readonly flows: readonly string[] }
>;

const JOURNEY_LIST = z.array(z.object({ id: z.string(), catalogFlows: z.array(z.string()).min(1) })).min(1);
const CLICKS = z.record(z.string(), z.number());

/** The journeys in one version of journeys.ts and journey-clicks.json; a journey without a count fails. */
export function measuredJourneys(journeysSource: string, clicksJson: string): MeasuredJourneys {
  const journeys = JOURNEY_LIST.safeParse(
    variableValue('lib/testing/journeys.ts', journeysSource, 'JOURNEYS'),
  );
  if (!journeys.success)
    throw new Error(
      `JOURNEYS cannot be read, so no journey can be followed: ${z.prettifyError(journeys.error)}`,
    );
  const counts = CLICKS.parse(JSON.parse(clicksJson));
  return new Map(
    journeys.data.map(({ id, catalogFlows }) => {
      const clicks = counts[id];
      if (clicks === undefined) throw new Error(`${id} has no click reference.`);
      return [id, { clicks, flows: catalogFlows }];
    }),
  );
}

/**
 * What a change does to each flow that a journey of the base measured and measures no more, while the catalog
 * still holds it: some journey must measure it, and one that newly does, whether it is new itself or not,
 * counts no more clicks than the journey that gave it up.
 */
export function successorProblems(
  base: MeasuredJourneys,
  current: MeasuredJourneys,
  catalog: ReadonlySet<string>,
): string[] {
  return [...base].flatMap(([id, { clicks, flows }]) =>
    flows
      .filter((flow) => catalog.has(flow) && !current.get(id)?.flows.includes(flow))
      .flatMap((flow) => {
        const measuring = [...current].filter(([, journey]) => journey.flows.includes(flow));
        if (!measuring.length)
          return [`${id} no longer measures ${flow}, which the catalog still holds, and no journey does`];
        return measuring
          .filter(([other, journey]) => !base.get(other)?.flows.includes(flow) && journey.clicks > clicks)
          .map(
            ([other, journey]) =>
              `${other} takes over ${flow} from ${id} with ${journey.clicks} clicks instead of ${clicks}`,
          );
      }),
  );
}
