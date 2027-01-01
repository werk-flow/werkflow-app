import { expect, test, type Page } from '@playwright/test';
import { grundlagenFindings, type DriftFinding, type DriftRule } from '../../lib/testing/drift/grundlagen';
import { filledPrimaryActions } from '../../lib/testing/primary-actions';
import { SCOPE_ROOT, inScope, outermostPatterns } from '../../lib/testing/drift/patterns';
import { grundlagenReference, placeGrundlagenProbes } from '../audit/support/drift/registry';
import type { DriftFault } from './drift-fixture';
import { openContractFixture } from './open-fixture';
import { switchScheme } from '../../lib/testing/scheme';

// Planted-defect proofs of the drift check's Grundlagen rules (lib/testing/drift/grundlagen.ts,
// #848 "No drift", rule 4): a page built of registry parts passes, and each planted fault fails its own
// rule. The page carries the app's compiled stylesheet, so sizes, the type scale and colours are the app's.

async function show(page: Page, width: number, fault?: DriftFault, converted = false): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(
    ({ name, asConverted }) => {
      window.uiContractDriftFault = name;
      window.uiContractDriftConverted = asConverted;
    },
    { name: fault, asConverted: converted },
  );
  await openContractFixture(page, 'drift-measures', { stylesheet: true, heading: 'Aufträge' });
  await placeGrundlagenProbes(page);
}

/** Grundlagen in main, as the drift check measures a page. */
const measure = (page: Page): Promise<DriftFinding[]> =>
  inScope(page, 'main', () => grundlagenFindings(page, grundlagenReference().glyphs, SCOPE_ROOT));

test('a page of registry parts follows Grundlagen at 1280 px, dark', async ({ page }) => {
  await switchScheme(page, 'dark');
  await show(page, 1280);
  await expect(page.getByRole('dialog')).not.toHaveCSS('box-shadow', 'none');
  expect(await measure(page)).toEqual([]);
});

// The job behind an open KI panel can still have several filled actions. Only the panel is under review.
test('only the open dialog counts over a page with two filled actions (dialog count 2)', async ({ page }) => {
  await show(page, 1280, 'second-primary');
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Bestätigen' });
  await confirm.evaluate((button) => button.after(button.cloneNode(true)));
  const findings = await inScope(page, 'layer', () =>
    grundlagenFindings(page, grundlagenReference().glyphs, SCOPE_ROOT),
  );
  expect(findings.map(({ found }) => found)).toEqual(['2 filled actions in a dialog']);
  // The full acceptance audit still counts both regions independently.
  const all = await page.evaluate(filledPrimaryActions, null);
  expect(all.map(({ actions }) => actions.length)).toEqual([2, 2]);
});

const FAULTS: Readonly<Record<DriftFault, DriftRule>> = {
  'resized-button': 'size',
  'off-scale-text': 'type',
  'stray-text-colour': 'colour',
  'faded-text': 'colour',
  'root-fill': 'colour',
  'hairline-fill': 'colour',
  'boxless-text': 'type',
  'opacity-faded-text': 'colour',
  'opacity-faded-icon': 'colour',
  'input-value-colour': 'colour',
  'generated-text': 'type',
  'placeholder-colour': 'colour',
  'stray-shadow': 'colour',
  'shadow-root-text': 'type',
  'unlisted-icon': 'glyph',
  'status-coloured-icon': 'glyph',
  'status-stroked-icon': 'glyph',
  'own-disc': 'glyph',
  'second-primary': 'primary',
};

const faults = Object.keys(FAULTS).filter((name): name is DriftFault => name in FAULTS);

for (const fault of faults)
  test(`the fault ${fault} breaks the ${FAULTS[fault]} rule, and only it`, async ({ page }) => {
    await show(page, 1280, fault);
    const findings = await measure(page);
    expect([...new Set(findings.map(({ rule }) => rule))], JSON.stringify(findings)).toEqual([FAULTS[fault]]);
  });

// Rule 7, no page left behind: a screen off the unconverted list renders its page part as its root.
test('a hand-built page has no page part as its root, a converted one has its own', async ({ page }) => {
  await show(page, 1280);
  expect(await inScope(page, 'main', () => outermostPatterns(page))).toEqual([]);
  await show(page, 1280, undefined, true);
  expect(await inScope(page, 'main', () => outermostPatterns(page))).toEqual(['list-page']);
  expect(await measure(page)).toEqual([]);
});

test('only a route retained by React is excluded from the page patterns', async ({ page }) => {
  await page.setContent(`<style>.hidden { display: none }</style>
    <main>
      <div data-pattern="chat-page"></div>
      <div style="display: none !important"><section><div data-pattern="page-tabs"></div></section></div>
      <div data-pattern="record-page" style="display: none !important"></div>
      <div class="hidden"><div data-pattern="list-page"></div></div>
      <div style="display: none"><div data-pattern="form"></div></div>
    </main>`);
  expect(await inScope(page, 'main', () => outermostPatterns(page))).toEqual([
    'chat-page',
    'list-page',
    'form',
  ]);
});

test('the field record counts a filled clock action below the fold', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => {
    window.uiContractDriftLayout = { page: 'field' };
  });
  await openContractFixture(page, 'drift-layouts', {
    stylesheet: true,
    heading: 'Einsatz',
    extraCss: '[data-pattern-region="main"] button {background-color:var(--primary)}',
  });
  await placeGrundlagenProbes(page);
  await expect(page.getByRole('button', { name: 'Arbeitszeit beenden' })).not.toBeInViewport();
  expect(await measure(page)).toEqual([
    {
      rule: 'primary',
      found: '2 filled actions in the page',
      where: 'Arbeitszeit beenden, Einsatz abschließen',
    },
  ]);
});
