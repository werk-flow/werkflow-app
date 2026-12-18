import { resolve } from 'node:path';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { writeJsonAtomically } from '../../../../lib/testing/runner/file-lock';
import { browserRunPaths } from '../../../../lib/testing/runs/run-paths';
import { currentRunKey } from '../../../golden/support/run-state';
import { grundlagenFindings, type DriftFinding } from '../../../../lib/testing/drift/grundlagen';
import { outermostPatterns } from '../../../../lib/testing/drift/patterns';
import { SCREEN_TABLE, UNCONVERTED_SCREENS } from '../../../../lib/testing/drift/screen-table';
import { grundlagenReference, placeGrundlagenProbes } from './registry';

/** Where a run keeps each screen's findings, converted or not: the work list of the screen packages. */
const DRIFT_EVIDENCE_DIRECTORY = 'drift';

const describe = ({ rule, found, where }: DriftFinding): string => `${rule}: ${found} at ${where}`;

/**
 * Holds a converted screen to Grundlagen (rule 4) and to its pattern root (rule 7) at the width and theme
 * the page shows. A screen still on the unconverted list is measured and its findings kept, unheld.
 */
export async function expectNoDrift(
  page: Page,
  testInfo: TestInfo,
  screen: string,
  view: { width: number; scheme: 'light' | 'dark' },
): Promise<void> {
  const row = SCREEN_TABLE[screen];
  if (!row) throw new Error(`${screen} has no row in lib/testing/drift/screen-table.ts.`);
  await placeGrundlagenProbes(page);
  const findings = await grundlagenFindings(page, grundlagenReference().glyphs);
  const roots = await outermostPatterns(page);
  const held = !UNCONVERTED_SCREENS.has(screen);
  const name = `${screen}-${view.width}-${view.scheme}.json`;
  const evidence = { screen, ...view, held, pattern: row.pattern, roots, findings };
  const run = browserRunPaths(resolve(__dirname, '../../../..'), currentRunKey());
  writeJsonAtomically(resolve(run.directory, DRIFT_EVIDENCE_DIRECTORY, name), evidence);
  await testInfo.attach(`drift-${name}`, { body: JSON.stringify(evidence), contentType: 'application/json' });
  if (!held) return;
  const where = `${screen} at ${view.width} px, ${view.scheme}`;
  expect
    .soft(roots, `${where}: renders the ${row.pattern} part as its root, or stands on the unconverted list`)
    .toEqual([row.pattern]);
  expect.soft(findings.map(describe), `${where} follows Grundlagen`).toEqual([]);
}
