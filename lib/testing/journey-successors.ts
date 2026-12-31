import { z } from 'zod';
import { variableValue } from './publication/shrink-only-lists';

// A new journey's first click count joins the references freely (lib/testing/publication/shrink-only-lists.ts,
// `firstCountJoins`), so a journey under a new name could raise its count. What stays the same under any name is
// the flow of docs/product/user-flow-catalog.md a journey measures, and the role that walks it. So the count is
// held for each flow of a role, whichever journeys measure it.

/** A journey's click reference, its role and the catalog flows it measures, by its id. */
export type MeasuredJourneys = ReadonlyMap<
  string,
  { readonly clicks: number; readonly role: string; readonly flows: readonly string[] }
>;

const JOURNEY_LIST = z
  .array(z.object({ id: z.string(), role: z.string(), catalogFlows: z.array(z.string()).min(1) }))
  .min(1);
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
    journeys.data.map(({ id, role, catalogFlows }) => {
      const clicks = counts[id];
      if (clicks === undefined) throw new Error(`${id} has no click reference.`);
      return [id, { clicks, role, flows: catalogFlows }];
    }),
  );
}

/** The lowest click count among a role's journeys that measure a flow, and those journeys by name. */
function measured(journeys: MeasuredJourneys, flow: string, role: string): { lowest: number; names: string } {
  const measuring = [...journeys].filter(
    ([, journey]) => journey.role === role && journey.flows.includes(flow),
  );
  return {
    lowest: Math.min(...measuring.map(([, { clicks }]) => clicks)),
    names: measuring.map(([id, { clicks }]) => `${id} (${clicks} clicks)`).join(', ') || 'no journey',
  };
}

/**
 * Each flow of a role at the base that lost its measurement or got longer: while the catalog still holds it,
 * some journey of the role measures it, and the lowest count among them is not above the lowest at the base. An
 * additional journey with more clicks joins freely, and another role's journey neither helps nor harms.
 */
export function flowProblems(
  base: MeasuredJourneys,
  current: MeasuredJourneys,
  catalog: ReadonlySet<string>,
): string[] {
  const roles = new Set([...base.values()].map(({ role }) => role));
  const flows = new Set([...base.values()].flatMap((journey) => journey.flows));
  return [...roles].flatMap((role) =>
    [...flows].flatMap((flow) => {
      const before = measured(base, flow, role);
      const now = measured(current, flow, role);
      return catalog.has(flow) && now.lowest > before.lowest
        ? [`${flow} of ${role} was measured by ${before.names}, and is now by ${now.names}`]
        : [];
    }),
  );
}
