import type { Arrangement, LayoutWidth } from './layouts';

/** An original opts into a separate work row. Values stay beside all work rows on desktop. */
export function comparisonProblem(plan: Arrangement<string>, width: LayoutWidth): string | null {
  const { rows } = plan;
  const form = plan.nested?.facts?.pattern === 'form';
  const names = rows.flat();
  const work = names.includes('main') ? 'main' : 'original';
  const start = names.includes('main') ? ['main'] : [];
  const columns = ['facts', work];
  const lines = names.includes('side');
  if (width === 1920 && lines) columns.push('side');
  const expected = [
    'header',
    ...(names.includes('quick') ? ['quick'] : []),
    ...(width === 375
      ? [...start, ...(form ? ['original', 'facts'] : ['facts', 'original'])]
      : [columns, ...(work === 'main' ? ['original'] : [])]),
    ...(width !== 1920 && lines ? ['side'] : []),
    ...(names.includes('history') ? ['history'] : []),
  ];
  if (JSON.stringify(rows) !== JSON.stringify(expected))
    return 'keep the original in the work column and the facts in comparison order';
  return null;
}
