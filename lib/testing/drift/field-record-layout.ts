import { isDeepStrictEqual } from 'node:util';
import type { Layout, LayoutWidth } from './layouts';

type FieldLayout = Required<Omit<Extract<Layout, { pattern: 'record-page' }>, 'scope'>>;

/** At the widest breakpoint main holds the steps and side the photos and proofs.
 * The contact column stays to the right of both. The phone puts its links above work. */
export function fieldRecordLayout(state: 'ready' | 'loading' | 'no-step'): FieldLayout {
  const hasStep = state !== 'no-step';
  const actions = state === 'loading' ? ['skeleton'] : ['button'];
  const components = {
    main: state === 'loading' ? actions : ['tabs-list'],
    quick: actions,
    ...(hasStep && { next: actions }),
  };
  const inside: FieldLayout[1280]['inside'] = { facts: ['quick'], ...(hasStep && { header: ['next'] }) };
  return {
    pattern: 'record-page',
    375: {
      rows: hasStep ? ['header', 'quick', 'main', 'next'] : ['header', 'quick', 'main'],
      docked: hasStep ? ['next'] : [],
      components,
    },
    1280: { rows: ['header', ['main', 'facts']], inside, components },
    1920: {
      rows: ['header', ['main', 'side', 'facts']],
      inside,
      components: { ...components, side: actions },
    },
  };
}

/** The assigned jobs in the company capture both have a next action. A missing
 * region in a page file cannot select a different state and escape measurement. */
export function fieldRecordProblems(
  layout: Layout,
  width: LayoutWidth,
  expected: FieldLayout[LayoutWidth],
): string[] {
  if (layout.pattern !== 'record-page' || layout.scope === 'layer')
    return ['the field record belongs in main'];
  const plan = layout[width];
  if (!plan) return ['the field record needs both work columns at 1920 px'];
  const problems: string[] = [];
  if (!isDeepStrictEqual(plan.rows, expected.rows))
    problems.push(`the field record rows must be ${JSON.stringify(expected.rows)}`);
  if (!isDeepStrictEqual(plan.inside ?? {}, expected.inside ?? {}))
    problems.push(
      width === 375 ? 'quick and next stand in their own rows' : 'next belongs in header and quick in facts',
    );
  if (!isDeepStrictEqual(plan.docked ?? [], expected.docked ?? []))
    problems.push(width === 375 ? 'only next docks on the phone' : 'no field region docks on desktop');
  if (!plan.components?.main?.includes('tabs-list')) problems.push('main needs its tab strip');
  for (const region of ['quick', 'next', 'side'] as const)
    if (expected.components?.[region] && !plan.components?.[region]?.includes('button'))
      problems.push(`${region} needs a button`);
  return problems;
}
