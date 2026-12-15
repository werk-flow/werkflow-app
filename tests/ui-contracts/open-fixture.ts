import { expect, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';

/**
 * Opens the isolated fixture page and mounts one named contract fixture from the bundle. With
 * `stylesheet`, the app's compiled stylesheet loads first, for contracts that need real layout;
 * `extraCss` then adds rules after it. `heading` is the fixture's own page title.
 */
export async function openContractFixture(
  page: Page,
  fixture: Window['uiContractFixture'],
  options: { stylesheet?: boolean; extraCss?: string; heading?: string } = {},
): Promise<void> {
  assertWorkspaceTestLock();
  const bundle = process.env.WERKFLOW_UI_CONTRACT_BUNDLE;
  if (!bundle) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  await page.route('http://localhost/ui-contracts**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html lang="de"><body><div id="root"></div></body></html>',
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
  await page.addScriptTag({ path: bundle });
  await expect(page.getByRole('heading', { name: options.heading ?? 'Komponentenverträge' })).toBeVisible();
}

/**
 * Opens the fixture page with the named page server-rendered and hydrated in
 * its own container; `beforeMount` runs in the page before the bundle loads.
 */
export async function openHydrationFixture(
  page: Page,
  name: 'instruction-hydration' | 'auftraege-hydration' | 'invoice-deliveries-hydration',
  beforeMount: () => void = () => undefined,
): Promise<void> {
  assertWorkspaceTestLock();
  const bundle = process.env.WERKFLOW_UI_CONTRACT_BUNDLE;
  if (!bundle) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  const url = 'http://localhost/ui-contracts';
  await page.route(url, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<html lang="de"><body><div id="root"></div><div id="hydration-root" data-fixture="${name}"></div></body></html>`,
    }),
  );
  await page.goto(url);
  await page.evaluate(beforeMount);
  await page.addScriptTag({ path: bundle });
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
