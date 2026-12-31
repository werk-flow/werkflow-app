import { expect, test, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { loadContractBundle, openContractFixture } from './open-fixture';

test.beforeEach(async ({ page }) => {
  assertWorkspaceTestLock();
  await page.route('http://localhost/ui-contracts**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto('http://localhost/ui-contracts?view=all&q=alt&link=employees');
  await page.evaluate(() => {
    window.uiContractFixture = 'document-search';
  });
  await loadContractBundle(page);
  await expect(searchField(page)).toHaveValue('alt');
});

function searchField(page: Page) {
  return page.getByRole('textbox', { name: 'Dokumente suchen' });
}

async function chooseAllLinks(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Verknüpfung: Mitarbeiter', exact: true }).click();
  await page.getByRole('combobox', { name: 'Verknüpfung filtern' }).click();
  await page.getByRole('option', { name: 'Alle Verknüpfungen', exact: true }).click();
}

/** The library with a link to one document. `q` marks the read, so a test can wait until it shows. */
function linkedDocument(q: string, read: 'ja' | 'nein'): string {
  return `/ui-contracts?document=vertrag&q=${q}&gelesen=${read}`;
}

async function commitRead(page: Page, q: string, read: 'ja' | 'nein'): Promise<void> {
  await page.evaluate((href) => window.listNavigationContract.commit(href), linkedDocument(q, read));
  await expect(page.getByLabel('Angezeigte Suche')).toHaveText(q);
}

async function openLinkedDocument(page: Page, read: 'ja' | 'nein'): Promise<void> {
  await page.goto(`http://localhost${linkedDocument('eins', read)}`);
  await page.evaluate(() => {
    window.uiContractFixture = 'document-search';
  });
  await loadContractBundle(page);
  await expect(page.getByLabel('Angezeigte Suche')).toHaveText('eins');
}

async function commitRequest(page: Page, index: number): Promise<void> {
  await page.evaluate((requestIndex) => {
    const request = window.listNavigationContract.requests[requestIndex];
    if (!request) throw new Error(`expected recorded library navigation request ${requestIndex}`);
    window.listNavigationContract.commit(request);
  }, index);
}

test('a filter commit that keeps the query does not overwrite the text typed meanwhile', async ({ page }) => {
  await chooseAllLinks(page);
  await searchField(page).fill('neu');
  await commitRequest(page, 0);
  await expect(searchField(page)).toHaveValue('neu');
  await searchField(page).press('Enter');
  await expect
    .poll(() => page.evaluate(() => window.listNavigationContract.requests))
    .toEqual(['/dokumente?view=all&q=alt', '/dokumente?view=all&q=neu']);
});

test('a search submitted while a filter change loads keeps that filter change', async ({ page }) => {
  await chooseAllLinks(page);
  await searchField(page).fill('neu');
  await searchField(page).press('Enter');
  await expect
    .poll(() => page.evaluate(() => window.listNavigationContract.requests[1]))
    .toBe('/dokumente?view=all&q=neu');
  await commitRequest(page, 0);
  await commitRequest(page, 1);
  await expect(searchField(page)).toHaveValue('neu');
  await expect(page.getByRole('button', { name: 'Verknüpfung: Alle', exact: true })).toBeVisible();
});

test('a changed query in the URL replaces the field text', async ({ page }) => {
  await searchField(page).fill('ungesendet');
  await page.evaluate(() => window.listNavigationContract.commit('/dokumente?view=all&q=extern', true));
  await expect(searchField(page)).toHaveValue('extern');
});

test('a failed refresh keeps an open document, and never reopens a closed one', async ({ page }) => {
  await openLinkedDocument(page, 'ja');
  const viewer = page.getByRole('dialog', { name: 'Vertrag.pdf' });
  await expect(viewer).toBeVisible();
  await commitRead(page, 'zwei', 'nein');
  await expect(viewer).toBeVisible();
  await commitRead(page, 'drei', 'ja');
  await expect(viewer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await commitRead(page, 'vier', 'nein');
  await commitRead(page, 'fuenf', 'ja');
  await expect(viewer).toHaveCount(0);
});
