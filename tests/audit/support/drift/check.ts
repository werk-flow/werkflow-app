import { resolve } from 'node:path';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { writeJsonAtomically } from '../../../../lib/testing/runner/file-lock';
import { browserRunPaths } from '../../../../lib/testing/runs/run-paths';
import { currentRunKey } from '../../../golden/support/run-state';
import { grundlagenFindings, type DriftFinding } from '../../../../lib/testing/drift/grundlagen';
import { fontFindings } from '../../../../lib/testing/drift/fonts';
import { layoutFindings } from '../../../../lib/testing/drift/layout-measure';
import { LAYOUTS, arrangementAt, layoutWidths } from '../../../../lib/testing/drift/layouts';
import { SCOPE_ROOT, inScope, outermostPatterns } from '../../../../lib/testing/drift/patterns';
import { SCREEN_TABLE, UNCONVERTED_SCREENS } from '../../../../lib/testing/drift/screen-table';
import { grundlagenReference, placeGrundlagenProbes } from './registry';

/** Where a run keeps each screen's findings, converted or not: the work list of the screen packages. */
const DRIFT_EVIDENCE_DIRECTORY = 'drift';

const describe = ({ rule, found, where }: DriftFinding): string => `${rule}: ${found} at ${where}`;

type Capture = { id: string; view: 'page' | 'dialog' };

export function captureTarget(screen: string, capture?: Capture) {
  const row = SCREEN_TABLE[screen];
  if (!row) throw new Error(`${screen} has no row in lib/testing/drift/screen-table.ts.`);
  // A dialog opened from a list has its own root. A registered layer keeps its own layout.
  const registered = LAYOUTS[screen];
  const dialog = capture?.view === 'dialog' && registered?.scope !== 'layer';
  const layout = dialog ? undefined : registered;
  const pattern = dialog ? 'dialog' : (layout?.pattern ?? row.pattern);
  const scope = dialog ? 'layer' : (layout?.scope ?? 'main');
  return { row, layout, pattern, scope } as const;
}

/**
 * Holds a converted screen to Grundlagen (rule 4), to its pattern root (rule 7), to its picked layout and
 * the registry parts each region draws (rule 5), and every text to the app's own font files, at the width
 * and theme the page shows, in main or, for a layer, in the topmost open dialog. A screen still on the
 * unconverted list is measured and its findings kept, unheld.
 */
export async function expectNoDrift(
  page: Page,
  testInfo: TestInfo,
  screen: string,
  view: { width: number; scheme: 'light' | 'dark' },
  capture?: Capture,
): Promise<void> {
  const { row, layout, pattern, scope } = captureTarget(screen, capture);
  const width = layout && layoutWidths(layout).find((held) => held === view.width);
  if (layout && !width)
    throw new Error(`${screen} has no layout at ${view.width} px in lib/testing/drift/layouts.ts.`);
  await placeGrundlagenProbes(page);
  const { roots, findings, fonts } = await inScope(page, scope, async () => {
    const outermost = await outermostPatterns(page);
    const basics = await grundlagenFindings(page, grundlagenReference().glyphs, SCOPE_ROOT);
    const alone = outermost.length === 1 && outermost[0] === pattern;
    const arrangement = layout && width && alone ? arrangementAt(layout, width) : null;
    const selected = row.selected === true;
    const placed = arrangement ? await layoutFindings(page, { pattern, arrangement, selected }) : [];
    const drawn = await fontFindings(page, SCOPE_ROOT);
    return { roots: outermost, findings: [...basics, ...placed, ...drawn.findings], fonts: drawn.evidence };
  });
  const held = !UNCONVERTED_SCREENS.has(screen);
  const name = `${capture?.id ?? screen}-${view.width}-${view.scheme}.json`;
  const evidence = { screen, ...view, held, scope, pattern, roots, findings, fonts };
  const run = browserRunPaths(resolve(__dirname, '../../../..'), currentRunKey());
  writeJsonAtomically(resolve(run.directory, DRIFT_EVIDENCE_DIRECTORY, name), evidence);
  await testInfo.attach(`drift-${name}`, { body: JSON.stringify(evidence), contentType: 'application/json' });
  if (!held) return;
  const where = `${capture?.id ?? screen} at ${view.width} px, ${view.scheme}`;
  expect
    .soft(roots, `${where}: renders the ${pattern} part as its root, or stands on the unconverted list`)
    .toEqual([pattern]);
  expect.soft(findings.map(describe), `${where} follows Grundlagen and its layout`).toEqual([]);
}
