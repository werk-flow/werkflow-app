import { expect, test } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { textInDom } from '../golden/support/steps/shared';
import { recordRenders } from './render-recorder';
import { loadContractBundle } from './open-fixture';

test.beforeEach(async ({ page }) => {
  assertWorkspaceTestLock();
  await recordRenders(page, { name: 'ListControls', prop: 'children' });
  await page.clock.install({ time: new Date('2026-09-08T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-09-08T10:00:01Z'));
  await page.route('http://localhost/ui-contracts**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto('http://localhost/ui-contracts');
  await page.evaluate(() => {
    window.uiContractFixture = 'list-navigation';
  });
  await loadContractBundle(page);
});

test('completed pagination does not become pending again after another control changes the URL', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Zweite Seite laden' }).click();
  await expect(page.getByLabel('Listenstatus')).toHaveText('Wird geladen');
  await page.evaluate(() => {
    const [firstRequest] = window.listNavigationContract.requests;
    if (!firstRequest) throw new Error('expected a recorded list navigation request');
    window.listNavigationContract.commit(firstRequest);
  });
  await expect(page.getByLabel('Listenstatus')).toHaveText('Bereit');
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?view=work'));
  await expect(page.getByLabel('Listenstatus')).toHaveText('Bereit');
  await page.clock.runFor(15_001);
  await expect(
    textInDom(page, 'Die Liste wurde noch nicht aktualisiert. Bitte aktualisiere die Seite.'),
  ).toHaveCount(0);
});

test('rapid searches retain the latest request across an intermediate URL commit', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Liste durchsuchen' }).fill('alt');
  await page.clock.runFor(251);
  await page.getByRole('textbox', { name: 'Liste durchsuchen' }).fill('neu');
  await page.clock.runFor(251);
  await page.evaluate(() => {
    const [firstRequest] = window.listNavigationContract.requests;
    if (!firstRequest) throw new Error('expected a recorded list navigation request');
    window.listNavigationContract.commit(firstRequest);
  });
  await expect(page.getByLabel('Listenstatus')).toHaveText('Wird geladen');
  await page.evaluate(() => {
    const secondRequest = window.listNavigationContract.requests[1];
    if (!secondRequest) throw new Error('expected a second recorded list navigation request');
    window.listNavigationContract.commit(secondRequest);
  });
  await expect(page.getByLabel('Listenstatus')).toHaveText('Bereit');
  await expect.poll(() => page.evaluate(() => location.search)).toContain('q=neu');
});

test('a filter change while a cleared search is pending keeps the search cleared across an earlier search commit', async ({
  page,
}) => {
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?page=1'));
  const search = page.getByRole('textbox', { name: 'Artikel durchsuchen' });
  await search.fill('Kupferrohr');
  await page.clock.runFor(200);
  await search.fill('');
  // The earlier read finishes after the clear, before its debounce fires.
  await page.evaluate(() => {
    const [firstRequest] = window.listNavigationContract.requests;
    if (!firstRequest) throw new Error('expected the earlier article search request');
    window.listNavigationContract.commit(firstRequest);
  });
  await expect(page.getByLabel('Angezeigte Artikelsuche')).toHaveText('Kupferrohr');
  await page.getByRole('button', { name: 'Werkzeug filtern' }).click();
  await page.evaluate(() => {
    const latestRequest = window.listNavigationContract.requests.at(-1);
    if (!latestRequest) throw new Error('expected the article type request');
    window.listNavigationContract.commit(latestRequest);
  });
  await expect(page.getByLabel('Artikeltyp')).toHaveText('tool');
  await expect(search).toHaveValue('');
  await expect.poll(() => page.evaluate(() => location.search)).toBe('?page=1&type=tool');
  await page.clock.runFor(200);
  expect(await page.evaluate(() => window.listNavigationContract.requests)).toEqual([
    '/ui-contracts?page=1&search=Kupferrohr',
    '/ui-contracts?page=1&type=tool',
  ]);
});

test("a filtered-to-empty list's reset clears its search and filters in the first frame and in the URL", async ({
  page,
}) => {
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?page=1'));
  const search = page.getByRole('textbox', { name: 'Artikel durchsuchen' });
  await search.fill('Kupferrohr');
  await page.clock.runFor(200);
  await page.getByRole('button', { name: 'Werkzeug filtern' }).click();
  await page.evaluate(() => {
    const latestRequest = window.listNavigationContract.requests.at(-1);
    if (!latestRequest) throw new Error('expected the article type request');
    window.listNavigationContract.commit(latestRequest);
  });
  await expect(page.getByLabel('Artikeltyp')).toHaveText('tool');
  await page.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByLabel('Artikeltyp')).toHaveText('all');
  await expect(page.getByRole('button', { name: 'Filter zurücksetzen' })).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => window.listNavigationContract.requests.at(-1)))
    .toBe('/ui-contracts?page=1&type=all&stock=all&location=all');
});

test('an inventory figure opens exactly the articles it counts, and a tab keeps the filters', async ({
  page,
}) => {
  const commit = (query: string) =>
    page.evaluate((url) => window.listNavigationContract.commit(url), `/ui-contracts?${query}`);
  const request = () =>
    page.evaluate(() =>
      Object.fromEntries(
        new URL(window.listNavigationContract.requests.at(-1) ?? '', location.origin).searchParams,
      ),
    );
  const tab = (name: RegExp) => page.getByRole('tab', { name });
  await commit('tab=locations&page=3&search=Kupferrohr&type=tool');
  await expect(tab(/^Lager/)).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('button', { name: /Unterdeckt/ }).click();
  await expect(tab(/^Alle Artikel/)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('textbox', { name: 'Artikel durchsuchen' })).toHaveValue('');
  expect(await request()).toEqual({
    tab: 'all',
    page: '1',
    type: 'all',
    stock: 'shortfall',
    location: 'all',
  });

  await commit('tab=all&page=2&search=Kupferrohr&stock=shortfall');
  await page.getByRole('button', { name: /Geplante Artikel/ }).click();
  await expect(tab(/^Geplant/)).toHaveAttribute('aria-selected', 'true');
  expect(await request()).toEqual({ tab: 'planned', page: '1', type: 'all', stock: 'all', location: 'all' });

  await commit('tab=all&page=2&search=Edelstahl&stock=shortfall');
  await tab(/^Geplant/).click();
  await expect(tab(/^Geplant/)).toHaveAttribute('aria-selected', 'true');
  expect(await request()).toEqual({ tab: 'planned', page: '1', search: 'Edelstahl', stock: 'shortfall' });
});

test('a tab whose read was given up does not come back with the next filter', async ({ page }) => {
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?tab=all'));
  const tab = (name: RegExp) => page.getByRole('tab', { name });
  await tab(/^Bewegungen/).click();
  await expect(tab(/^Bewegungen/)).toHaveAttribute('aria-selected', 'true');
  await page.clock.runFor(15_001);
  await expect(tab(/^Alle Artikel/)).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('button', { name: 'Werkzeug filtern' }).click();
  await expect(page.getByLabel('Artikeltyp')).toHaveText('tool');
  expect(await page.evaluate(() => window.listNavigationContract.requests.at(-1))).toContain('tab=all');
  await expect(tab(/^Alle Artikel/)).toHaveAttribute('aria-selected', 'true');
});

test('a settled search keeps the space before the next word', async ({ page }) => {
  const search = page.getByRole('textbox', { name: 'Artikel durchsuchen' });
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?search=Rohr'));
  await expect(search).toHaveValue('Rohr');
  await search.fill('Rohr ');
  await page.clock.runFor(200);
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?search=Rohr+&page=1'));
  await expect.poll(() => page.getByLabel('Angezeigte Artikelsuche').textContent()).toBe('Rohr ');
  expect(await page.getByLabel('Suche für die Trefferzahl').textContent()).toBe('Rohr');
  await search.pressSequentially('rot');
  await expect(search).toHaveValue('Rohr rot');
});

test('a timed-out order reset restores the status and supplier of the visible list', async ({ page }) => {
  const supplier = 'b0000000-0000-4000-8000-000000000001';
  const url = `/ui-contracts?tab=orders&orderState=bestellt&supplier=${supplier}`;
  await page.evaluate((href) => window.listNavigationContract.commit(href), url);
  const filters = page.getByLabel('Bestellfilter', { exact: true });
  await expect(filters).toHaveText(`bestellt ${supplier}`);
  await page.getByRole('button', { name: 'Alle Bestellungen zeigen' }).click();
  await expect(filters).toHaveText('all all');
  await page.clock.runFor(15_001);
  await expect(filters).toHaveText(`bestellt ${supplier}`);
});

test('a queued return to the current URL stays pending until dispatched and then settles', async ({
  page,
}) => {
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?page=1'));
  const search = page.getByRole('textbox', { name: 'Liste durchsuchen' });
  await search.fill('verwerfen');
  await page.clock.runFor(250);
  await search.fill('');
  await expect(page.getByLabel('Listenstatus')).toHaveText('Wird geladen');
  await page.clock.runFor(250);
  await expect(page.getByLabel('Listenstatus')).toHaveText('Bereit');
  expect(await page.evaluate(() => window.listNavigationContract.requests)).toEqual([
    '/ui-contracts?page=1&q=verwerfen',
    '/ui-contracts?page=1',
  ]);
});

test('clearing a search before its first dispatch cancels it without making a router request', async ({
  page,
}) => {
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?page=1'));
  const search = page.getByRole('textbox', { name: 'Liste durchsuchen' });
  await search.fill('verwerfen');
  await search.fill('');
  await expect(page.getByLabel('Listenstatus')).toHaveText('Bereit');
  await page.clock.runFor(250);
  expect(await page.evaluate(() => window.listNavigationContract.requests)).toEqual([]);
});

test('returning to an in-flight search settles when it commits without dispatching it twice', async ({
  page,
}) => {
  const search = page.getByRole('textbox', { name: 'Liste durchsuchen' });
  await search.fill('Kupfer');
  await page.clock.runFor(250);
  await search.fill('Kupferrohr');
  await search.fill('Kupfer');
  await page.evaluate(() => {
    const [firstRequest] = window.listNavigationContract.requests;
    if (!firstRequest) throw new Error('expected the in-flight search request');
    window.listNavigationContract.commit(firstRequest);
  });
  await expect(page.getByLabel('Listenstatus')).toHaveText('Bereit');
  await page.clock.runFor(250);
  expect(await page.evaluate(() => window.listNavigationContract.requests)).toEqual([
    '/ui-contracts?q=Kupfer&page=1',
  ]);
});

test('dispatching a search does not render the unchanged list again before its URL commits', async ({
  page,
}) => {
  await page.getByRole('textbox', { name: 'Liste durchsuchen' }).fill('Kupfer');
  await expect(page.getByLabel('Listenstatus')).toHaveText('Wird geladen');
  const renders = await page.evaluate(() => window.uiContractRenders.length);
  expect(renders).toBeGreaterThan(0);
  await page.clock.runFor(250);
  await expect.poll(() => page.evaluate(() => window.listNavigationContract.requests.length)).toBe(1);
  expect(await page.evaluate(() => window.uiContractRenders.length)).toBe(renders);
});

test('a keystroke between a URL commit and its passive effects still navigates', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Liste durchsuchen' }).fill('alt');
  await page.clock.runFor(251);
  // The next keystroke lands right after the commit renders, before React
  // flushes that commit's passive effects (audit:wave-1:a1-kunden, q=kein-a1-kund).
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const status = document.querySelector('output[aria-label="Listenstatus"]');
        const input = document.querySelector('input[aria-label="Liste durchsuchen"]');
        const [firstRequest] = window.listNavigationContract.requests;
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        if (!status || !(input instanceof HTMLInputElement) || !firstRequest || !setValue) {
          reject(new Error('expected the search input, the status and a recorded request'));
          return;
        }
        new MutationObserver((_, observer) => {
          if (status.textContent !== 'Bereit') return;
          observer.disconnect();
          setValue.call(input, 'alte');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          resolve();
        }).observe(status, { childList: true, characterData: true, subtree: true });
        window.listNavigationContract.commit(firstRequest);
      }),
  );
  await page.clock.runFor(251);
  expect(await page.evaluate(() => window.listNavigationContract.requests)).toEqual([
    '/ui-contracts?q=alt&page=1',
    '/ui-contracts?q=alte&page=1',
  ]);
  await expect(page.getByLabel('Listenstatus')).toHaveText('Wird geladen');
});

test('history navigation cancels a queued search and new pagination uses that URL', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Liste durchsuchen' }).fill('verwerfen');
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?view=folders', true));
  await expect(page.getByLabel('Listenstatus')).toHaveText('Bereit');
  await page.clock.runFor(251);
  expect(await page.evaluate(() => window.listNavigationContract.requests.length)).toBe(0);
  await page.getByRole('button', { name: 'Zweite Seite laden' }).click();
  await expect
    .poll(() => page.evaluate(() => window.listNavigationContract.requests[0]))
    .toBe('/ui-contracts?view=folders&page=2');
});

test('another control replaces an unfinished request and cancels its queued follow-up', async ({ page }) => {
  await page.getByRole('button', { name: 'Zweite Seite laden' }).click();
  await expect(page.getByLabel('Listenstatus')).toHaveText('Wird geladen');
  await page.getByRole('textbox', { name: 'Liste durchsuchen' }).fill('verwerfen');
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?view=work'));
  await expect(page.getByLabel('Listenstatus')).toHaveText('Bereit');
  await page.clock.runFor(15_001);
  expect(await page.evaluate(() => window.listNavigationContract.requests.length)).toBe(1);
  await expect(
    textInDom(page, 'Die Liste wurde noch nicht aktualisiert. Bitte aktualisiere die Seite.'),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Zweite Seite laden' }).click();
  await expect
    .poll(() => page.evaluate(() => window.listNavigationContract.requests[1]))
    .toBe('/ui-contracts?view=work&page=2');
});

test('pager retains a distinct count announcement and truthful loading feedback while a page is pending', async ({
  page,
}) => {
  const pager = page.getByRole('navigation', { name: 'Testliste', exact: true });
  const count = pager.getByRole('status', { name: 'Eintragsanzahl', exact: true });
  await expect(count).toHaveText('1–50 von 61');
  await pager.getByRole('button', { name: 'Weiter', exact: true }).click();
  await expect(pager.getByRole('status', { name: 'Liste wird geladen', exact: true })).toBeVisible();
  await expect(count).toHaveCount(1);
  await expect(count).toHaveText('1–50 von 61');
  await expect(count.getByRole('status')).toHaveCount(0);
  await expect(pager.getByRole('status', { name: 'Wird gespeichert', exact: true })).toHaveCount(0);
  await expect(pager.getByRole('button', { name: 'Weiter', exact: true })).toBeDisabled();
  await expect(pager.getByRole('button', { name: 'Zurück', exact: true })).toBeDisabled();
  await page.evaluate(() => {
    const [firstRequest] = window.listNavigationContract.requests;
    if (!firstRequest) throw new Error('expected a recorded list navigation request');
    window.listNavigationContract.commit(firstRequest);
  });
  await expect(count).toHaveText('51–61 von 61');
  await expect(pager.getByRole('status', { name: 'Liste wird geladen', exact: true })).toHaveCount(0);
  await expect(pager.getByRole('button', { name: 'Zurück', exact: true })).toBeEnabled();
  await expect(pager.getByRole('button', { name: 'Weiter', exact: true })).toBeDisabled();
});
