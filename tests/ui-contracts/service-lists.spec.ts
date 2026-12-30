import { expect, test, type Page } from '@playwright/test';
import { frameBreaches } from '@/lib/testing/skeleton-geometry/geometry';
import {
  readSkeletonGeometry,
  startSkeletonGeometry,
  stopSkeletonGeometry,
} from '@/lib/testing/skeleton-geometry/recorder';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';
import { EQUIPMENT_LIST, SERVICE_CASE_LIST } from '@/components/service/service-list-frame';

async function openList(page: Page, list: 'service-case-list' | 'equipment-list') {
  await openContractFixture(page, list, {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Service',
  });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}
/** The server answers the newest navigation: its URL commits and the list reads that page. */
async function commitNavigation(page: Page): Promise<string> {
  return page.evaluate(() => {
    const request = window.listNavigationContract.requests.at(-1);
    if (!request) throw new Error('expected a recorded list navigation request');
    window.listNavigationContract.commit(request);
    return request;
  });
}

test('the Wartung link keeps keyboard focus when leaving Anlagen', async ({ page }) => {
  await openList(page, 'equipment-list');
  const link = page.getByRole('link', { name: 'Wartung', exact: true });
  await link.focus();
  const original = await link.evaluateHandle((node) => node);
  await page.evaluate(() => window.listNavigationContract.commit('/ui-contracts?area=wartung'));
  await expect(link).toHaveAttribute('aria-current', 'page');
  expect(await link.evaluate((node, previous) => node === previous, original)).toBe(true);
  await expect(link).toBeFocused();
});

test('browser Back closes the equipment dialog without opening a service case', async ({ page }) => {
  await openList(page, 'service-case-list');
  await page.evaluate(() => {
    window.history.pushState(null, '', '/ui-contracts?area=anlagen');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  const save = page.getByRole('button', { name: 'Speichern', exact: true });
  await page.getByRole('button', { name: 'Anlage', exact: true }).click();
  await expect(save).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Servicefall', exact: true })).toBeVisible();
  await expect(save).toHaveCount(0);
  await page.goForward();
  await expect(page.getByRole('button', { name: 'Anlage', exact: true })).toBeVisible();
  await expect(save).toHaveCount(0);
});

// A wide service list shows a row beside it. The click previews, the title link and a narrower screen open
// the record, and closing gives the focus back to the row.
test('a wide service case list previews rows and a narrower one opens them', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await openList(page, 'service-case-list');
  const preview = page.getByRole('complementary');
  const firstTitle = 'Heizung im Dachgeschoss wird nicht warm';
  await expect(preview.getByText(firstTitle, { exact: true })).toBeVisible();
  for (const fact of [
    'SRV-2026-002',
    'Nacharbeit erforderlich',
    'Dringlichkeit: Hoch',
    'Hausverwaltung Lindenhof',
    'Lindenstraße 4, 12345 Musterstadt',
    'ANL-2026-001 · Gastherme Keller',
    'A-2026-014 · Therme prüfen',
    'Noch ungeklärt',
    '01.12.2026, 09:15',
  ])
    await expect(preview.getByText(fact, { exact: true })).toBeVisible();
  await expect(preview.getByRole('link', { name: 'Öffnen', exact: true })).toHaveAttribute(
    'href',
    '/service/faelle/SRV-2026-002',
  );

  await page.getByRole('row', { name: /Wasserhahn tropft/ }).click();
  await expect(preview.getByText('Wasserhahn tropft', { exact: true })).toBeVisible();
  await expect(preview.getByText('Auftrag', { exact: true })).toHaveCount(0);
  const trigger = page.getByRole('button', {
    name: 'Vorschau: Wasserhahn tropft, SRV-2026-001',
    exact: true,
  });
  await expect(trigger).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.serviceListContract.opened)).toEqual([]);

  await preview.getByRole('button', { name: 'Vorschau schließen', exact: true }).click();
  await expect(preview).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(preview.getByText('Wasserhahn tropft', { exact: true })).toBeVisible();

  // Another search shows its own first row, not the picked one.
  await page
    .getByRole('textbox', { name: 'Servicefälle nach Nummer, Kunde, Einsatzort oder Anlage durchsuchen' })
    .fill('Heizung');
  await expect.poll(() => page.evaluate(() => window.listNavigationContract.requests.length)).toBe(1);
  await commitNavigation(page);
  await expect(preview.getByText(firstTitle, { exact: true })).toBeVisible();

  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(preview).toHaveCount(0);
  const opener = page.getByRole('button', { name: 'Status: Offen', exact: true });
  await opener.click();
  const status = page.getByRole('combobox', { name: 'Servicefälle nach Status filtern', exact: true });
  await expect(status).toHaveText(/Offene Servicefälle/);
  await status.click();
  await expect(page.getByRole('option')).toHaveCount(9);
  await page.keyboard.press('Escape');
  await expect(status).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  await page.getByRole('cell', { name: 'Hoch', exact: true }).click();
  expect(await page.evaluate(() => window.serviceListContract.opened)).toEqual([
    '/service/faelle/SRV-2026-002',
  ]);
});

test('a failed equipment refresh keeps the last row and its preview inert until retry', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openList(page, 'equipment-list');
  const preview = page.getByRole('complementary');
  await expect(preview.getByText('SN-4711', { exact: true })).toBeVisible();
  await page.evaluate((event) => {
    window.serviceListContract.failing = true;
    window.dispatchEvent(new Event(event));
  }, ROUTE_REFRESH_EVENT);
  await expect(visibleText(page, EQUIPMENT_LIST.stale)).toBeVisible();
  await expect(preview.locator('[inert]')).toContainText('SN-4711');
  await page.evaluate(() => {
    window.serviceListContract.failing = false;
  });
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(preview.getByRole('link', { name: 'Öffnen', exact: true })).toHaveAttribute(
    'href',
    '/service/anlagen/ANL-2026-001',
  );
  await expect(textInDom(page, EQUIPMENT_LIST.stale)).toHaveCount(0);
});

// A create leads the list until its read holds it, and a failed read keeps the rows and says so.
test('a new service case leads the list, and a failed refresh keeps the rows with a retry', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await openList(page, 'service-case-list');
  await page.getByRole('button', { name: 'Servicefall', exact: true }).click();
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  // A pending row reads as a status, not as a row, so the order comes from the table body.
  const rows = page.getByRole('table').locator('tbody tr');
  const pending = page.getByRole('table').locator('[data-pending-row]');
  const saved = [/Heizung im Dachgeschoss wird nicht warm/, /Wasserhahn tropft/];
  await expect(rows).toHaveText([/Neuer Wasserschaden/, ...saved]);
  await expect(pending.getByRole('link')).toHaveCount(0);

  await page.evaluate(() => {
    window.serviceListContract.failing = true;
    window.serviceListContract.settleCreate?.(true);
  });
  const notice = visibleText(page, SERVICE_CASE_LIST.stale);
  await expect(notice).toBeVisible();
  // The rows stay on screen, but nobody acts on them while they may be out of date.
  const preview = page.getByRole('complementary');
  await expect(
    page.getByRole('main').locator('[inert]').filter({ hasText: 'Wasserhahn tropft' }),
  ).toHaveCount(1);
  await page.evaluate((event) => {
    window.serviceListContract.failing = false;
    window.dispatchEvent(new Event(event));
  }, ROUTE_REFRESH_EVENT);
  await expect(preview.locator('[inert]')).toContainText('Heizung im Dachgeschoss');
  await expect(
    page.getByRole('main').locator('[inert]').filter({ hasText: 'Wasserhahn tropft' }),
  ).toHaveCount(1);
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(notice).toHaveCount(0);
  await expect(pending).toHaveCount(0);
  await expect(rows).toHaveText([/Neuer Wasserschaden/, ...saved]);
  // A late route response for the same query cannot undo a confirmed live read.
  await page.evaluate((event) => {
    window.serviceListContract.cases.shift();
    window.dispatchEvent(new Event(event));
  }, ROUTE_REFRESH_EVENT);
  await expect(rows).toHaveText([/Neuer Wasserschaden/, ...saved]);

  await expect(page.getByRole('status').filter({ hasText: 'Servicefälle' })).toHaveText('3 Servicefälle');
});

// The phone keeps its filters in one sheet and names each set one above the list.
test('the phone filters service cases in a sheet and removes the filter from its chip', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openList(page, 'service-case-list');
  const row = page.getByRole('link', { name: /Heizung im Dachgeschoss wird nicht warm/ });
  await expect(row).toContainText('Hausverwaltung Lindenhof · Lindenstraße 4');
  await expect(row).toContainText('SRV-2026-002 · 1 Anlage · Hoch');
  await page.getByRole('button', { name: 'Filter 1', exact: true }).click();
  await page.getByRole('combobox', { name: 'Servicefälle nach Status filtern', exact: true }).click();
  await page.getByRole('textbox', { name: 'Status suchen' }).fill('Neu');
  await page.getByRole('option', { name: 'Neu', exact: true }).click();
  await page.getByRole('button', { name: 'Ergebnisse anzeigen', exact: true }).click();
  expect(await commitNavigation(page)).toBe('/ui-contracts?status=new&page=1');
  await expect(row).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Wasserhahn tropft/ })).toBeVisible();
  await page.getByRole('button', { name: 'Status: Neu entfernen', exact: true }).click();
  expect(await commitNavigation(page)).toBe('/ui-contracts?page=1');
  await expect(row).toBeVisible();
});

// The equipment list keeps its search and filters when the first read fails, and a new Anlage lands last.
test('the equipment list filters, recovers from a failed first read and places a new Anlage last', async ({
  page,
}) => {
  await openList(page, 'equipment-list');
  const table = page.getByRole('table');
  const rows = table.locator('tbody tr');
  const active = [/Gastherme Keller.*Musterwerk.*GT 20.*Aktiv/, /Lüftung Laden.*Nicht erfasst/];
  await expect(rows).toHaveText(active);

  await page.getByRole('button', { name: 'Archivierte anzeigen', exact: true }).click();
  expect(await commitNavigation(page)).toBe('/ui-contracts?archived=1&page=1');
  await expect(rows).toHaveText([...active, /Alter Speicher.*Archiviert/]);
  await page.getByRole('button', { name: 'Kategorie: Alle', exact: true }).click();
  await page.getByRole('combobox', { name: 'Anlagen nach Kategorie filtern', exact: true }).click();
  await page.getByRole('option', { name: 'Lüftung', exact: true }).click();

  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    window.serviceListContract.failing = true;
  });
  expect(await commitNavigation(page)).toBe('/ui-contracts?archived=1&page=1&category=ventilation');
  await expect(visibleText(page, EQUIPMENT_LIST.failure)).toBeVisible();
  await expect(page.getByRole('textbox', { name: /^Anlagen nach Nummer, .* durchsuchen$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Kategorie: Lüftung', exact: true })).toHaveText(
    'Kategorie: Lüftung',
  );
  // Without rows to own a pending creation, the dialog keeps its normal record navigation.
  await page.getByRole('button', { name: 'Anlage', exact: true }).click();
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  expect(await page.evaluate(() => window.serviceListContract.opened)).toEqual([
    '/service/anlagen/ANL-2026-004',
  ]);
  await page.evaluate(() => {
    window.serviceListContract.failing = false;
  });
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  await expect(rows).toHaveText([/Lüftung Laden/]);

  await page.getByRole('button', { name: 'Anlage', exact: true }).click();
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(rows).toHaveText([/Lüftung Laden/, /Neue Wärmepumpe/]);
  await expect(table.locator('[data-pending-row]')).toBeVisible();
  await page.evaluate(() => window.serviceListContract.settleCreate?.(false));
  await expect(visibleText(page, 'Das Speichern ist fehlgeschlagen.')).toBeVisible();
  await expect(rows).toHaveText([/Lüftung Laden/]);
});

test('a failed first read leaves service creation with the dialog instead of a missing listener', async ({
  page,
}) => {
  await openList(page, 'service-case-list');
  await page.evaluate(() => {
    window.serviceListContract.failing = true;
    window.listNavigationContract.commit('/ui-contracts?status=all');
  });
  await expect(visibleText(page, SERVICE_CASE_LIST.failure)).toBeVisible();
  await page.getByRole('button', { name: 'Servicefall', exact: true }).click();
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  expect(await page.evaluate(() => window.serviceListContract.opened)).toEqual([
    '/service/faelle/SRV-2026-003',
  ]);
});

test('removing the sole archive chip returns keyboard focus to the toggle', async ({ page }) => {
  await openList(page, 'equipment-list');
  const toggle = page.getByRole('button', { name: 'Archivierte anzeigen', exact: true });
  await toggle.click();
  await commitNavigation(page);
  await page.getByRole('button', { name: 'Archivierte: eingeblendet entfernen', exact: true }).press('Enter');
  await commitNavigation(page);
  await expect(toggle).toBeFocused();
});

for (const [list, filter, title, chip] of [
  ['equipment-list', 'category=ventilation&q=L', 'Lüftung Laden', 'Kategorie: Lüftung entfernen'],
  ['service-case-list', 'status=new&q=Wasser', 'Wasserhahn tropft', 'Status: Neu entfernen'],
] as const) {
  test(list + ' returns from an expired page without clearing search or filters', async ({ page }) => {
    await openList(page, list);
    await page.evaluate(
      (params) => window.listNavigationContract.commit('/ui-contracts?' + params + '&page=2'),
      filter,
    );
    await expect(page.getByRole('button', { name: 'Zurück', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Zur ersten Seite', exact: true }).click();
    await expect(page.getByRole('main').getByRole('textbox')).toHaveValue(
      new URLSearchParams(filter).get('q') ?? '',
    );
    await expect(page.getByRole('button', { name: chip, exact: true })).toBeVisible();
    expect(await commitNavigation(page)).toBe('/ui-contracts?' + filter + '&page=1');
    await expect(page.getByRole('row').filter({ hasText: title })).toBeVisible();
  });
}

async function listPositions(page: Page) {
  return page.getByRole('main').evaluate((main) => {
    const items = [
      'header',
      '[data-pattern-region="tools"]',
      '[data-pattern-region="filters"]',
      '[data-pattern-region="results"]',
      '[data-pattern-region="detail"]',
      '[data-pattern-region="primary"]',
      '[data-slot="list-row"], tbody tr',
    ];
    return items.flatMap((selector) => {
      const part = [...main.querySelectorAll(selector)].find((element) => element.checkVisibility());
      if (!part) return [];
      const { x, y, width, height } = part.getBoundingClientRect();
      return selector.includes('results') ? [x, y, width] : [x, y, width, height];
    });
  });
}

async function showRead(page: Page, loading: Window['serviceListContract']['loading'], failing = false) {
  await page.evaluate(
    ({ event, loading, failing }) => {
      Object.assign(window.serviceListContract, { loading, failing });
      window.dispatchEvent(new Event(event));
    },
    { event: ROUTE_REFRESH_EVENT, loading, failing },
  );
  await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(loading ? 0 : 1);
}

for (const list of ['service-case-list', 'equipment-list'] as const) {
  const cases = list === 'service-case-list';
  test(list + ' keeps the same content regions while the route loads', async ({ page }) => {
    await openList(page, list);
    await startSkeletonGeometry(page);
    for (const width of [1280, 375, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await showRead(page, 'route');
      await expect(
        page.getByRole('main').locator('[data-pattern-region="results"]').getByRole('status'),
      ).toHaveText(cases ? 'Servicefälle werden geladen.' : 'Anlagen und Geräte werden geladen.');
      const loading = await readSkeletonGeometry(page);
      await showRead(page, false);
      const ready = await readSkeletonGeometry(page);
      expect(
        frameBreaches(loading, ready),
        JSON.stringify({ width, loading: loading.parts, ready: ready.parts }),
      ).toEqual([]);
    }
    await stopSkeletonGeometry(page);
  });
  for (const failed of [false, true]) {
    test(
      list + ' signals a queued create until the read ' + (failed ? 'fails' : 'succeeds'),
      async ({ page }) => {
        await openList(page, list);
        await showRead(page, 'route');
        const create = page.getByRole('button', { name: cases ? 'Servicefall' : 'Anlage', exact: true });
        await create.click();
        expect(await create.getAttribute('aria-busy')).toBe('true');
        await expect(create).toBeDisabled();
        await showRead(page, false, failed);
        await expect(page.getByRole('button', { name: 'Speichern', exact: true })).toBeVisible();
        await expect(create).toBeEnabled();
      },
    );
  }
  test(
    list + ' holds the toolbar, results, first row and preview in place while loading',
    async ({ page }) => {
      await openList(page, list);
      const nav = page.getByRole('navigation', { name: 'Servicebereiche', exact: true });
      await expect(nav.getByRole('link')).toHaveText([
        'Servicefälle',
        'Anlagen & Geräte',
        'Wartung',
        'Bereitschaft',
      ]);
      await expect(nav.locator('[aria-current="page"]')).toHaveAttribute(
        'href',
        cases ? '/service/faelle' : '/service/anlagen',
      );
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      const main = page.getByRole('main');
      const header = main.locator('header');
      await expect(header.getByRole('status')).toHaveText(cases ? '2 Servicefälle' : '2 Anlagen');
      // Compare the usual one-line status. A long label takes its own line on a phone.
      await page.evaluate(() => {
        const first = window.serviceListContract.cases[0];
        if (first) first.status = 'new';
      });
      await showRead(page, 'route');
      await showRead(page, false);
      for (const width of [320, 375, 768, 1280, 1536, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(page.getByRole('complementary')).toHaveCount(width >= 1536 ? 1 : 0);
        if (list === 'equipment-list' && width >= 768) {
          const badge = main
            .locator('[data-slot="badge"]')
            .filter({ hasText: 'Vorübergehend außer Betrieb', visible: true });
          await expect(badge).toHaveText('Vorübergehend außer Betrieb');
          const size = await badge.evaluate((element) => {
            const cell = element.closest('td, a')?.getBoundingClientRect();
            const rect = element.getBoundingClientRect();
            return {
              height: rect.height,
              fits:
                cell &&
                rect.left >= cell.left &&
                rect.right <= cell.right &&
                element.scrollWidth <= element.clientWidth,
            };
          });
          expect(size, 'The longest equipment state fits its row on one line at ' + width).toEqual({
            height: 22,
            fits: true,
          });
        }
        const ready = await listPositions(page);
        for (const phase of ['route', 'switch'] as const) {
          await showRead(page, phase);
          await expect(nav).toHaveCount(phase === 'route' ? 1 : 0);
          await expect(main.locator('[data-pattern-region="primary"]')).toHaveCount(2);
          const loading = await listPositions(page);
          expect(loading, String(width)).toHaveLength(ready.length);
          for (const [index, position] of ready.entries())
            expect(
              Math.abs(position - (loading[index] ?? Infinity)),
              JSON.stringify({ width, index, ready, loading }),
            ).toBeLessThanOrEqual(8);
        }
        await showRead(page, false);
      }
    },
  );

  test(list + ' reserves the count line before the header hydrates', async ({ page }) => {
    await openList(page, list);
    const header = page.getByRole('main').locator('header');
    await expect(header.getByRole('status')).toHaveText(cases ? '2 Servicefälle' : '2 Anlagen');
    for (const width of [320, 375, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const serverHeight = await page.evaluate(
        (cases) => window.serviceListContract.serverHeaderHeight(cases),
        cases,
      );
      expect
        .soft(serverHeight, 'Server header before hydration at ' + width)
        .toBe(await header.evaluate((node) => node.clientHeight));
    }
  });

  test(list + ' keeps the first switch header and failed read aligned without a count', async ({ page }) => {
    await openList(page, list);
    const main = page.getByRole('main');
    const header = main.locator('header');
    const search = main.getByRole('textbox');
    const count = header.getByRole('status');
    for (const width of [320, 375, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(count).toHaveText(cases ? '2 Servicefälle' : '2 Anlagen');
      const height = await header.evaluate((node) => node.clientHeight);
      const top = await search.evaluate((node) => node.getBoundingClientRect().top);
      await showRead(page, 'plain');
      expect
        .soft(await header.evaluate((node) => node.clientHeight), 'First switch at ' + width)
        .toBe(height);
      await expect(count).toHaveCount(0);
      await showRead(page, false, true);
      await expect(
        visibleText(page, cases ? SERVICE_CASE_LIST.failure : EQUIPMENT_LIST.failure),
      ).toBeVisible();
      await expect(count).toHaveCount(0);
      expect.soft(await header.evaluate((node) => node.clientHeight), 'Failed read at ' + width).toBe(height);
      expect
        .soft(await search.evaluate((node) => node.getBoundingClientRect().top), 'Search at ' + width)
        .toBe(top);
      await page.evaluate(() => {
        window.serviceListContract.failing = false;
      });
      await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).press('Enter');
      await expect(count).toBeVisible();
    }
  });

  test(
    list + ' keeps every field in one keyboard and touch target beside the tablet sidebar',
    async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await openList(page, list);
      const main = page.getByRole('main');
      // The fixture omits the shell. Leave its sidebar's space beside the list.
      await main.evaluate((node) => {
        node.style.width = 'calc(100% - 248px)';
      });
      const table = main.getByRole('table');
      await expect(table.locator('thead')).toHaveCSS('position', 'sticky');
      await page.setViewportSize({ width: 1024, height: 900 });
      await expect(table).toHaveCount(0);
      await page.setViewportSize({ width: 768, height: 900 });
      const row = main.getByRole('link', { name: cases ? /Heizung im Dachgeschoss/ : /Gastherme Keller/ });
      const href = cases ? '/service/faelle/SRV-2026-002' : '/service/anlagen/ANL-2026-001';
      await expect(table).toHaveCount(0);
      await expect(row).toHaveAttribute('href', href);
      await expect(row).toContainText('Hausverwaltung Lindenhof · Lindenstraße 4');
      await expect(row).toContainText(
        cases ? 'SRV-2026-002 · 1 Anlage · Hoch' : 'ANL-2026-001 · Wärmeerzeugung',
      );
      await expect(row).toContainText(cases ? 'Nacharbeit erforderlich' : 'Musterwerk · GT 20');
      if (!cases) await expect(row).toContainText('Aktiv');
      const box = await row.evaluate((node) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return {
          width,
          height,
          hit: node.contains(document.elementFromPoint(x + width - 4, y + height - 4)),
          fits: node.scrollWidth <= node.clientWidth,
        };
      });
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.hit).toBe(true);
      expect(box.fits).toBe(true);
      await row.focus();
      await page.keyboard.press('Tab');
      await expect(
        main.getByRole('link', { name: cases ? /Wasserhahn tropft/ : /Lüftung Laden/ }),
      ).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(row).toBeFocused();
      await page.route('**/service/**', (route) => route.fulfill({ body: '' }));
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL('http://localhost' + href);
    },
  );
}
