import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { CLOCK_OUTBOX_CHUNK_URL } from './clock-outbox-chunk';

const bundleUrl = 'http://localhost/ui-contract-bundle.js';

/** The fixture the page asks for: the hydrated one in its own container, or the one the spec named. */
const fixtureOf = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => document.getElementById('hydration-root')?.dataset.fixture ?? window.uiContractFixture);

/**
 * Fails a test that opens a fixture openedFixtures did not read in its spec, in a run of every spec
 * too: a change to that fixture would otherwise select a run without this spec.
 */
function assertReadFixture(listing: string, fixture: string | undefined): void {
  const spec = basename(test.info().file);
  const opened = z.record(z.string(), z.array(z.string())).parse(JSON.parse(readFileSync(listing, 'utf8')));
  if (fixture !== undefined && opened[spec]?.includes(fixture)) return;
  const fixtures = readdirSync('tests/ui-contracts/fixtures').map((file) => file.replace(/\.tsx$/, ''));
  throw new Error(
    fixture !== undefined && fixtures.includes(fixture)
      ? `openedFixtures (lib/testing/selection/opened-fixtures.ts) did not read the fixture ${fixture} in ${spec}, so a change to it would not run this spec. Write the name out in the spec or its support module.`
      : `No fixture is named ${fixture}. The fixtures are: ${fixtures.join(', ')}.`,
  );
}

/**
 * Loads the bundle of the page's fixture into the open page as a served script. Passed as a file path,
 * Playwright reads all of its bytes and sends them through the protocol as one string, which took seconds
 * a test. Registered last, this route wins over a page route whose pattern also covers its address.
 * Chromium reads the script in the charset its response names; WebKit drops that charset and reads it in
 * the page's own encoding, so a page loaded in WebKit declares UTF-8 (openContractFixture does).
 */
export async function loadContractBundle(page: Page, entry?: string): Promise<void> {
  const bundles = process.env.WERKFLOW_UI_CONTRACT_BUNDLES;
  const listing = process.env.WERKFLOW_UI_CONTRACT_OPENED;
  if (!bundles || !listing) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  const fixture = entry ?? (await fixtureOf(page));
  assertReadFixture(listing, fixture);
  const path = join(bundles, `${fixture}.js`);
  await page.route(bundleUrl, (route) =>
    route.fulfill({ path, contentType: 'text/javascript; charset=utf-8' }),
  );
  await page.route(CLOCK_OUTBOX_CHUNK_URL, (route) =>
    route.fulfill({ body: '', contentType: 'text/javascript; charset=utf-8' }),
  );
  await page.addScriptTag({ url: bundleUrl });
}

/**
 * Opens the isolated fixture page and mounts one named contract fixture from the bundle. With
 * `stylesheet`, the app's compiled stylesheet loads first, for contracts that need real layout;
 * `extraCss` then adds rules after it. `heading` is the fixture's own page title.
 */
export async function openContractFixture(
  page: Page,
  fixture: string,
  options: { stylesheet?: boolean; extraCss?: string; heading?: string } = {},
): Promise<void> {
  assertWorkspaceTestLock();
  await page.route('http://localhost/ui-contracts**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html lang="de"><head><meta charset="utf-8"></head><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto('http://localhost/ui-contracts');
  if (options.stylesheet) {
    const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
    if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
    await page.addStyleTag({ path: css });
  }
  if (options.extraCss) await page.addStyleTag({ content: options.extraCss });
  await page.evaluate((name) => {
    window.uiContractFixture = name;
  }, fixture);
  await loadContractBundle(page);
  await expect(page.getByRole('heading', { name: options.heading ?? 'Komponentenverträge' })).toBeVisible();
}

/**
 * Opens the fixture page with the named page server-rendered and hydrated in
 * its own container; `beforeMount` runs in the page before the bundle loads.
 */
export async function openHydrationFixture(
  page: Page,
  name: `${string}-hydration`,
  beforeMount: () => void = () => undefined,
): Promise<void> {
  assertWorkspaceTestLock();
  const url = 'http://localhost/ui-contracts';
  await page.route(url, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<html lang="de"><body><div id="root"></div><div id="hydration-root" data-fixture="${name}"></div></body></html>`,
    }),
  );
  await page.goto(url);
  await page.evaluate(beforeMount);
  await loadContractBundle(page);
}

/** The panel at a record's top that holds the page's next step, and its one filled button. */
export function nextStepPanel(page: Page) {
  return page.getByRole('main').locator('[data-pattern-region="next"]');
}

/** Waits for the exact call history with its last call still held open. */
export async function expectHeldWrite(page: Page, ...kinds: [string, ...string[]]): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => ({
        kinds: window.uiContractWrites.calls.map((call) => call.kind),
        open: window.uiContractWrites.answer !== null,
      })),
    )
    .toEqual({ kinds, open: true });
}

/** Answers the held write: `null` accepts it, a string refuses it with that error code. */
export async function answerHeldWrite(page: Page, refusal: string | null): Promise<void> {
  await page.evaluate((code) => {
    const answer = window.uiContractWrites.answer;
    if (!answer) throw new Error('No write is held open.');
    answer(code);
  }, refusal);
}

/** The answer a form shows above its buttons, such as a refused save's. */
export const formFeedback = (page: Page): Locator => page.locator('[data-pattern-region="feedback"]');

/** Holds the download of the field controls, so a test sees the surface before they arrive. */
export const holdFieldEditor = (page: Page) =>
  page.evaluate(() => {
    window.uiContractFieldEditor = { loads: 0, answer: null };
  });
export const fieldEditorLoads = (page: Page) => page.evaluate(() => window.uiContractFieldEditor?.loads);
export const answerFieldEditor = (page: Page, loaded: boolean) =>
  page.evaluate((result) => window.uiContractFieldEditor?.answer?.(result), loaded);
