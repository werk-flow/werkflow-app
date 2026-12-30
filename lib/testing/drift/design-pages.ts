import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Browser, Page } from '@playwright/test';
import { DESKTOP, VIEWPORT_HEIGHT } from '../../../tests/audit/support/open-layer-plan';
import { COMPARED_PARTS } from './compared-parts';
import { partSizes } from './grundlagen';
import type { DesignView, View } from './screen-comparison';

// The pages of the signed-off design, one self-contained HTML file per mockup and width in the private
// planning repository. They are read where they lie: nothing of them enters this repository, and their
// images go to the git-ignored run folder (docs/technical/drift-guard.md).

/** What stands around the page in a design: the sidebar and the phone's tab bar belong to the app shell. */
const DESIGN_ROOT = '.mainwrap';
const DESIGN_SHELL = '.mtabs';

/** The design's name for the one state a company capture holds (`?zustand=`). */
const DESIGN_LOADING = 'laedt';

const PARTS = Object.entries(COMPARED_PARTS).map(([part, { measures, design }]) => ({
  part,
  measures,
  selector: `:is(${design}):not(${DESIGN_SHELL} *)`,
}));

/** Why the opened page does not show what was asked for, or null. */
async function pageProblem(page: Page, view: View, state: 'loading' | undefined): Promise<string | null> {
  const shown = await page.evaluate(
    (root) => ({
      root: document.querySelector(root)?.checkVisibility() ?? false,
      theme: document.documentElement.dataset.theme,
      state: document.documentElement.dataset.zustand,
    }),
    DESIGN_ROOT,
  );
  if (!shown.root) return 'the design page did not render';
  if (shown.theme !== view.scheme) return `the design page has no ${view.scheme} theme`;
  if (state && shown.state !== DESIGN_LOADING) return `the design has no ${state} state`;
  return null;
}

/** Measures and photographs one design page in one view; a page that is absent or did not render says so. */
export async function measureDesign(
  browser: Pick<Browser, 'newContext'>,
  input: { pages: string; mockup: string; view: View; state: 'loading' | undefined; image: string },
): Promise<DesignView> {
  const { pages, mockup, view, state, image } = input;
  const name = `${mockup}-${view.width}.html`;
  const file = resolve(pages, name);
  if (!existsSync(file)) return { ...view, problem: `the design page ${name} is absent` };
  const context = await browser.newContext({
    viewport: { width: view.width, height: VIEWPORT_HEIGHT[view.width] ?? DESKTOP.height },
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  try {
    const url = pathToFileURL(file);
    url.searchParams.set('theme', view.scheme);
    if (state) url.searchParams.set('zustand', DESIGN_LOADING);
    await page.goto(url.href);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const problem = await pageProblem(page, view, state);
    if (problem) return { ...view, problem };
    const parts = await partSizes(page, DESIGN_ROOT, PARTS);
    if (parts.length === 0) return { ...view, problem: 'the design page draws no part this command knows' };
    // On the phone the design scrolls as a document, as the app's phone captures show the whole page.
    await page.screenshot({ path: image, fullPage: view.width === 375, animations: 'disabled' });
    return { ...view, image, parts };
  } finally {
    await context.close();
  }
}
