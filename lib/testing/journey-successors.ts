import { z } from 'zod';
import { variableValue } from './publication/shrink-only-lists';

// A new journey's first click count joins the references freely (lib/testing/publication/shrink-only-lists.ts,
// `firstCountJoins`), so a journey under a new name could raise its count. What stays the same under any name is
// the flow of docs/product/user-flow-catalog.md a journey measures. So the count is held for each flow, whichever
// journeys measure it.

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

/** The lowest click count among the journeys that measure a flow, and those journeys by name. */
function measured(journeys: MeasuredJourneys, flow: string): { lowest: number; names: string } {
  const measuring = [...journeys].filter(([, { flows }]) => flows.includes(flow));
  return {
    lowest: Math.min(...measuring.map(([, { clicks }]) => clicks)),
    names: measuring.map(([id, { clicks }]) => `${id} (${clicks} clicks)`).join(', ') || 'no journey',
  };
}

/**
 * Each flow of the base that lost its measurement or got longer: while the catalog still holds it, some journey
 * measures it, and the lowest count among its journeys is not above the lowest at the base. An additional
 * journey with more clicks joins freely.
 */
export function flowProblems(
  base: MeasuredJourneys,
  current: MeasuredJourneys,
  catalog: ReadonlySet<string>,
): string[] {
  const flows = new Set([...base.values()].flatMap((journey) => journey.flows));
  return [...flows].flatMap((flow) => {
    const before = measured(base, flow);
    const now = measured(current, flow);
    return catalog.has(flow) && now.lowest > before.lowest
      ? [`${flow} was measured by ${before.names}, and is now by ${now.names}`]
      : [];
  });
}
