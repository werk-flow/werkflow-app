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

test('a view opens in place from its address, and says where the filters apply', async ({ page }) => {
  const views = page.getByRole('navigation', { name: 'Dokumente anzeigen' });
  const folders = views.getByRole('link', { name: 'Dokumente', exact: true });
  await expect(folders).toHaveAttribute('href', '/dokumente?view=folders&q=alt');
  await expect(views.getByRole('link', { name: 'Alle Dateien' })).toHaveAttribute('aria-current', 'page');
  // The view changes in the first frame, before its files arrive.
  await folders.click();
  await expect(folders).toHaveAttribute('aria-current', 'page');
  await expect(page.getByLabel('Bibliotheksstatus')).toHaveText('Wird geladen');
  await expect
    .poll(() => page.evaluate(() => window.listNavigationContract.requests))
    .toEqual(['/dokumente?view=folders&q=alt']);
  await commitRequest(page, 0);
  await page.getByRole('button', { name: 'Kategorie: Alle', exact: true }).click();
  const filter = page.getByRole('dialog');
  await expect(filter.getByRole('combobox', { name: 'Kategorie filtern' })).toBeDisabled();
  await expect(
    filter.getByText('Kategorie- und Verknüpfungsfilter sind in „Alle Dateien“ verfügbar.'),
  ).toBeVisible();
});

test('beside the trash and the search every view keeps its whole name on a tablet', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await openContractFixture(page, 'document-search', { stylesheet: true });
  // The app's sidebar takes this much of the screen.
  await page.evaluate(() => document.body.style.setProperty('padding-left', '250px'));
  const views = page.getByRole('navigation', { name: 'Dokumente anzeigen' });
  await expect(views.getByRole('link')).toHaveCount(3);
  const hidden = await views.evaluate((nav) => {
    const strip = nav.firstElementChild;
    return strip ? strip.scrollWidth - strip.clientWidth : null;
  });
  expect(hidden).toBe(0);
});

test('the views keep their place where nothing can be created', async ({ page }) => {
  await openContractFixture(page, 'document-search', { stylesheet: true });
  const create = page.getByRole('button', { name: 'Erstellen', exact: true });
  const views = page.getByRole('navigation', { name: 'Dokumente anzeigen' });
  await expect(create).toHaveCount(0);
  const without = await views.boundingBox();
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?view=all'));
  await expect(create.filter({ visible: true })).toHaveCount(1);
  expect(await views.boundingBox()).toEqual(without);
});

test('on the phone one sheet holds both filters, and a chip takes one away', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: 'Filter, 1 aktiv', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Filter' });
  await expect(sheet.getByRole('combobox')).toHaveCount(2);
  await expect(sheet.getByText('sind in „Alle Dateien“ verfügbar')).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Ergebnisse anzeigen' }).click();
  await page.getByRole('button', { name: 'Verknüpfung: Mitarbeiter entfernen' }).click();
  await expect
    .poll(() => page.evaluate(() => window.listNavigationContract.requests))
    .toEqual(['/dokumente?view=all&q=alt']);
});

test('a changed query in the URL replaces the field text', async ({ page }) => {
  await searchField(page).fill('ungesendet');
  await page.evaluate(() => window.listNavigationContract.commit('/dokumente?view=all&q=extern', true));
  await expect(searchField(page)).toHaveValue('extern');
});

test('a search cleared between a URL commit and its passive effects stays requested', async ({ page }) => {
  await searchField(page).fill('neu');
  await searchField(page).press('Enter');
  await expect.poll(() => page.evaluate(() => window.listNavigationContract.requests.length)).toBe(1);
  // Clearing the field lands right after the commit renders, before React
  // flushes that commit's passive effects.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const shownSearch = document.querySelector('output[aria-label="Angezeigte Suche"]');
        const input = document.querySelector('input[aria-label="Dokumente suchen"]');
        const [firstRequest] = window.listNavigationContract.requests;
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        if (!shownSearch || !(input instanceof HTMLInputElement) || !firstRequest || !setValue) {
          reject(new Error('expected the search field, the shown search and a recorded request'));
          return;
        }
        new MutationObserver((_, observer) => {
          if (shownSearch.textContent !== 'neu') return;
          observer.disconnect();
          setValue.call(input, '');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          resolve();
        }).observe(shownSearch, { childList: true, characterData: true, subtree: true });
        window.listNavigationContract.commit(firstRequest);
      }),
  );
  await expect(page.getByLabel('Bibliotheksstatus')).toHaveText('Wird geladen');
  await searchField(page).fill('neu');
  await searchField(page).press('Enter');
  await expect
    .poll(() => page.evaluate(() => window.listNavigationContract.requests))
    .toEqual([
      '/dokumente?view=all&q=neu&link=employees',
      '/dokumente?view=all&link=employees',
      '/dokumente?view=all&q=neu&link=employees',
    ]);
});

test('a linked document that could not be read opens once a retry reads it', async ({ page }) => {
  await openLinkedDocument(page, 'nein');
  const viewer = page.getByRole('dialog', { name: 'Vertrag.pdf' });
  await expect(viewer).toHaveCount(0);
  await commitRead(page, 'zwei', 'ja');
  await expect(viewer).toBeVisible();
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
