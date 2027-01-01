import { expect, test, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '../../lib/testing/runner/workspace-test-lock';
import { openPage, revealStreamedContentAfterEachLoad } from '../golden/support/streamed-content';

// The document right after a load, as two failed runs left it. React keeps a
// Suspense boundary's streamed content in `<div hidden id="S:…">` at the end
// of `<body>` until its batched reveal. An update made React render the same
// content on the client first, so the document holds a shown and a hidden
// copy until the reveal removes the streamed one. `audit:wave-1:a1-kunden`
// failed on this state: `getByLabel('Kunden durchsuchen') resolved to 2
// elements`. The fixture page never reveals by itself; the test does, as
// React's reveal would.
const searchField = '<input type="text" aria-label="Kunden durchsuchen">';
const fixtureUrl = 'http://localhost/kunden';

const documentAfterLoad = `<!doctype html><html lang="de"><body>
    <main>${searchField}</main>
    <div hidden id="S:2"><h2>Kundenliste</h2>${searchField}</div>
  </body></html>`;

async function serve(page: Page): Promise<void> {
  await page.route(fixtureUrl, (route) =>
    route.fulfill({ contentType: 'text/html; charset=utf-8', body: documentAfterLoad }),
  );
}

function search(page: Page) {
  return page.getByLabel('Kunden durchsuchen');
}

/** What React's batched reveal does once the client rendered the boundary: the streamed copy goes. */
async function reveal(page: Page): Promise<void> {
  await page.evaluate(() => document.getElementById('S:2')?.remove());
}

test.beforeEach(() => {
  assertWorkspaceTestLock();
});

test('goto returns only after React revealed what it streamed, while both copies exist', async ({
  context,
}) => {
  const page = await openPage(context);
  await serve(page);
  const loaded = page.waitForEvent('load');
  let returnedAt = 0;
  const going = page.goto(fixtureUrl).then(() => {
    returnedAt = Date.now();
  });
  await loaded;
  // The document loaded with both copies; the fixture page reveals nothing by itself.
  await expect(search(page)).toHaveCount(2);
  const revealedAt = Date.now();
  await reveal(page);
  await going;
  expect(returnedAt).toBeGreaterThanOrEqual(revealedAt);
  await expect(search(page)).toBeVisible();
});

test('a streamed container that never reveals fails goto, naming the container and its text', async ({
  context,
}) => {
  const page = await openPage(context);
  await serve(page);
  await expect(page.goto(fixtureUrl)).rejects.toThrow(/still hidden: S:2 "Kundenliste"/);
});

test('a streamed container that never reveals fails reload the same way', async ({ page }) => {
  await serve(page);
  await page.goto(fixtureUrl);
  revealStreamedContentAfterEachLoad(page);
  await expect(page.reload()).rejects.toThrow(/still hidden: S:2 "Kundenliste"/);
});
