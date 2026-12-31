import { resolve } from 'node:path';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { writeJsonAtomically } from '../../../../lib/testing/runner/file-lock';
import { browserRunPaths } from '../../../../lib/testing/runs/run-paths';
import { currentRunKey } from '../../../golden/support/run-state';
import { grundlagenFindings, partSizes, type DriftFinding } from '../../../../lib/testing/drift/grundlagen';
import { COMPARED_PARTS } from '../../../../lib/testing/drift/compared-parts';
import { fontFindings } from '../../../../lib/testing/drift/fonts';
import { layoutFindings } from '../../../../lib/testing/drift/layout-measure';
import { LAYOUTS, arrangementAt, layoutWidths } from '../../../../lib/testing/drift/layouts';
import { SCOPE_ROOT, inScope, outermostPatterns } from '../../../../lib/testing/drift/patterns';
import { SCREEN_TABLE, UNCONVERTED_SCREENS } from '../../../../lib/testing/drift/screen-table';
import { grundlagenReference, placeGrundlagenProbes } from './registry';

/** Where a run keeps each screen's findings, converted or not: the work list of the screen packages. */
const DRIFT_EVIDENCE_DIRECTORY = 'drift';

const describe = ({ rule, found, where }: DriftFinding): string => `${rule}: ${found} at ${where}`;

const APP_PARTS = Object.entries(COMPARED_PARTS).map(([part, { measures, app }]) => ({
  part,
  measures,
  selector: app,
}));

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

type DriftView = { width: number; scheme: 'light' | 'dark' };

/** Measures the drift of the open screen and keeps it as the run's evidence, with every part's size if asked. */
async function measureDrift(
  page: Page,
  testInfo: TestInfo,
  screen: string,
  view: DriftView,
  { capture, withParts }: { capture: Capture | undefined; withParts: boolean },
): Promise<{ held: boolean; pattern: string; roots: string[]; findings: DriftFinding[] }> {
  const { row, layout, pattern, scope } = captureTarget(screen, capture);
  const width = layout && layoutWidths(layout).find((held) => held === view.width);
  if (layout && !width)
    throw new Error(`${screen} has no layout at ${view.width} px in lib/testing/drift/layouts.ts.`);
  await placeGrundlagenProbes(page);
  const { roots, findings, fonts, parts } = await inScope(page, scope, async () => {
    const outermost = await outermostPatterns(page);
    const basics = await grundlagenFindings(page, grundlagenReference().glyphs, SCOPE_ROOT);
    const alone = outermost.length === 1 && outermost[0] === pattern;
    const arrangement = layout && width && alone ? arrangementAt(layout, width) : null;
    const selected = row.selected === true;
    const placed = arrangement ? await layoutFindings(page, { pattern, arrangement, selected }) : [];
    const drawn = await fontFindings(page, SCOPE_ROOT);
    return {
      roots: outermost,
      findings: [...basics, ...placed, ...drawn.findings],
      fonts: drawn.evidence,
      parts: withParts ? await partSizes(page, SCOPE_ROOT, APP_PARTS) : undefined,
    };
  });
  const held = !UNCONVERTED_SCREENS.has(screen);
  const name = `${capture?.id ?? screen}-${view.width}-${view.scheme}.json`;
  const evidence = { screen, ...view, held, scope, pattern, roots, findings, fonts, parts };
  const run = browserRunPaths(resolve(__dirname, '../../../..'), currentRunKey());
  writeJsonAtomically(resolve(run.directory, DRIFT_EVIDENCE_DIRECTORY, name), evidence);
  await testInfo.attach(`drift-${name}`, { body: JSON.stringify(evidence), contentType: 'application/json' });
  return { held, pattern, roots, findings };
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
  view: DriftView,
  capture?: Capture,
): Promise<void> {
  const measured = await measureDrift(page, testInfo, screen, view, { capture, withParts: false });
  const { held, pattern, roots, findings } = measured;
  if (!held) return;
  const where = `${capture?.id ?? screen} at ${view.width} px, ${view.scheme}`;
  expect
    .soft(roots, `${where}: renders the ${pattern} part as its root, or stands on the unconverted list`)
    .toEqual([pattern]);
  expect.soft(findings.map(describe), `${where} follows Grundlagen and its layout`).toEqual([]);
}

/**
 * Records a capture for the comparison with its design (`bun run compare:screen`), which lists its findings
 * and parts and fails on them itself. Only a comparison's own captures call it; every other run asserts.
 */
export async function recordDrift(
  page: Page,
  testInfo: TestInfo,
  screen: string,
  view: DriftView,
  capture: Capture,
): Promise<void> {
  await measureDrift(page, testInfo, screen, view, { capture, withParts: true });
}
