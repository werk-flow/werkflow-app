import { expect, test, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../audit/support/axe';
import { switchScheme } from '@/lib/testing/scheme';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

const settings = '/einstellungen/buchhaltung';
const summary = 'November 2026 ist noch offen, Oktober 2026 wartet auf Antwort';
const results = (page: Page) => page.getByRole('main').locator('[data-pattern-region="results"]');

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: width === 375 ? 812 : 800 });
  await openContractFixture(page, 'accounting-months', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Rechnungen',
  });
  await expect(page.getByRole('main').getByText(summary)).toBeVisible();
}

async function change(page: Page, result: Window['accountingMonths']) {
  await page.evaluate((value) => {
    window.accountingMonths = value;
    window.dispatchEvent(new Event('ui-contract:route-refresh'));
  }, result);
}

function tabsTop(page: Page) {
  return page
    .getByRole('navigation', { name: 'Rechnungsbereiche' })
    .evaluate((nav) => nav.getBoundingClientRect().top);
}

test('at 375 the tabs stay in place with one outstanding month or none', async ({ page }) => {
  await open(page, 375);
  const filled = await page.evaluate(() => window.accountingMonths);
  if (!filled || filled === 'loading' || filled.kind !== 'months') throw new Error('Expected month rows');
  await change(page, 'loading');
  await expect(page.getByRole('status', { name: 'Übergaben werden geladen' })).toBeVisible();
  const top = await tabsTop(page);
  for (const [state, label] of [
    ['open', 'Offen'],
    ['accepted', 'Angenommen'],
  ] as const) {
    await change(page, { kind: 'months', rows: filled.rows.filter((row) => row.state === state) });
    await expect(results(page).getByText(label, { exact: true }).filter({ visible: true })).toHaveCount(1);
    expect.soft(await tabsTop(page), state).toBe(top);
  }
});

for (const width of [375, 1280]) {
  const phone = width === 375;
  const rows = (page: Page) =>
    results(page).locator(phone ? '[data-slot="list-row"]:visible' : 'tbody tr:visible');

  test(`at ${width} the office sees each handover, its predecessor and what is missing without opening a row`, async ({
    page,
  }, info) => {
    await open(page, width);
    await expect(page.getByRole('link', { name: 'Buchhaltung' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('table')).toHaveCount(phone ? 0 : 1);
    if (!phone)
      await expect(page.getByRole('columnheader')).toHaveText([
        'Monat',
        'Status',
        'Seit',
        'Belege',
        'Änderung offener Posten',
      ]);
    await expect(rows(page)).toHaveCount(4);
    if (phone) await expect(rows(page).getByText('Änderung offener Posten')).toHaveCount(4);
    await expect(rows(page)).toContainText([
      'November 2026',
      'Oktober 2026',
      'Oktober 2026',
      'September 2026',
    ]);
    await expect(rows(page)).toContainText(['Offen', 'Wartet auf Antwort', 'Ersetzt', 'Angenommen']);
    await expect(rows(page)).toContainText([
      '3 Punkte zu klären',
      'Übergabe 3, ersetzt Übergabe 2',
      'Übergabe 2',
      'Übergabe 1',
    ]);
    await expect(rows(page)).toContainText(['47.046,40 €', '39.865,00 €', '39.865,00 €', '28.512,40 €']);
    await expect(rows(page).filter({ hasText: 'Wartet auf Antwort' })).toContainText(
      phone ? 'seit 16.12.2026' : '16.12.2026',
    );
    await expect(rows(page).filter({ hasText: 'November 2026' })).toContainText(phone ? '21 Belege' : '21');
    await expect(results(page).getByRole('link', { name: /November 2026/ })).toHaveAttribute(
      'href',
      '/rechnungen/buchhaltung/2026-11',
    );
    for (const [label, month, id] of [
      ['Wartet auf Antwort', '2026-10', 'third'],
      ['Ersetzt', '2026-10', 'second'],
      ['Angenommen', '2026-09', 'first'],
    ] as const) {
      const row = rows(page).filter({ hasText: new RegExp(label) });
      await expect(row.getByRole('link').or(row.and(page.getByRole('link')))).toHaveAttribute(
        'href',
        `/rechnungen/buchhaltung/${month}?stapel=${id}`,
      );
    }
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await expect(results(page).getByRole('button')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Einstellungen' })).toHaveAttribute('href', settings);
    await expectNoAxeViolations(page, 'accounting months', { include: 'main' });
    for (const scheme of ['light', 'dark'] as const) {
      await switchScheme(page, scheme);
      await page.screenshot({ path: info.outputPath(`list-${width}-${scheme}.png`), animations: 'disabled' });
    }
  });

  test(`at ${width} a late document and a rejected or unsent handover stay distinct after a signal`, async ({
    page,
  }) => {
    await open(page, width);
    await page.evaluate(() => {
      const row = { month: '2026-09-01', document_count: 1, sum_cents: -123456 };
      const batch = {
        ...row,
        state_at: '2026-10-01T11:00:00Z',
        period_from: '2026-09-01',
        period_to: '2026-09-30',
        replaces_export_id: null,
        replaces_number: null,
      };
      window.accountingMonths = {
        kind: 'months',
        rows: [
          { ...row, state: 'open', finding_count: 1 },
          { ...batch, state: 'draft', number: 2, export_id: 'second' },
          { ...batch, state: 'rejected', number: 1, export_id: 'first' },
          { ...row, month: '2026-08-01', state: 'open', finding_count: null },
          { ...row, month: '2026-07-01', state: 'open', finding_count: 0 },
        ],
      };
      window.dispatchEvent(new CustomEvent('ui-contract:realtime', { detail: 'open_item_signals' }));
    });
    await expect(rows(page)).toContainText([
      'weitere Übergabe',
      'Bereit zur Übergabe',
      'Abgelehnt',
      'August 2026',
      'Juli 2026',
    ]);
    await expect(rows(page).filter({ hasText: 'weitere Übergabe' })).toContainText('1 Punkt zu klären');
    if (phone) await expect(rows(page).filter({ hasText: 'weitere Übergabe' })).toContainText('1 Beleg');
    await expect(rows(page).filter({ hasText: 'weitere Übergabe' })).toContainText('-1.234,56 €');
    await expect(rows(page).filter({ hasText: 'zu klären' })).toHaveCount(1);
    await expect(page.getByRole('main').getByText(summary)).toHaveCount(0);
  });

  test(`at ${width} only missing accounts offer setup and an ended month has a date`, async ({ page }) => {
    await open(page, width);
    await change(page, { kind: 'no-accounts' });
    await expect(page.getByRole('main').getByText('Noch keine Konten eingetragen')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Konten eintragen' })).toHaveAttribute('href', settings);
    await expect(results(page).getByRole('link')).toHaveCount(1);
    await change(page, { kind: 'no-months', month: '2026-09-01' });
    await expect(page.getByRole('main').getByText('Noch nichts zu übergeben')).toBeVisible();
    await expect(
      page
        .getByRole('main')
        .getByText('Ab dem 01.10.2026 siehst du hier den September, wenn es dafür Belege gibt.'),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Konten eintragen' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Einstellungen' })).toHaveAttribute('href', settings);
  });

  test(`at ${width} a failed refresh keeps the months and summary until retry succeeds`, async ({ page }) => {
    await open(page, width);
    const area = results(page);
    await change(page, null);
    await expect(area.getByRole('status')).toContainText('nicht aktualisiert');
    await expect(area.locator('[inert]')).toContainText('47.046,40 €');
    await expect(page.getByRole('main').getByText(summary)).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.evaluate(() => {
      window.accountingMonths = { kind: 'no-accounts' };
    });
    await area.getByRole('button', { name: 'Erneut versuchen' }).click();
    await expect(area.getByRole('link', { name: 'Konten eintragen' })).toBeVisible();
    await expect(area.locator('[data-stale]')).toHaveCount(0);
    await expect(area).not.toContainText('47.046,40 €');
    await expect(page.getByRole('main').getByText(summary)).toHaveCount(0);
    await change(page, null);
    await expect(area.locator('[inert]')).toContainText('Konten eintragen');
    await expect(page.getByRole('link', { name: 'Einstellungen' })).toHaveCount(0);
  });

  test(`at ${width} the note below half a year of months keeps its place after loading`, async ({ page }) => {
    await open(page, width);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const noteTop = () =>
      results(page)
        .getByText('Konten und Debitorennummern')
        .evaluate((note) => note.getBoundingClientRect().top);
    await change(page, {
      kind: 'months',
      rows: [10, 9, 8, 7, 6, 5].map((month) => ({
        month: `2026-${String(month).padStart(2, '0')}-01`,
        state: 'accepted',
        state_at: '2026-12-15T11:00:00Z',
        document_count: 18,
        sum_cents: 3986500,
        export_id: String(month),
        number: month,
        period_from: `2026-${String(month).padStart(2, '0')}-01`,
        period_to: new Date(Date.UTC(2026, month, 0)).toISOString().slice(0, 10),
        replaces_export_id: null,
        replaces_number: null,
      })),
    });
    await expect(rows(page)).toHaveCount(6);
    const loaded = await noteTop();
    await change(page, 'loading');
    await expect(page.getByRole('status', { name: 'Übergaben werden geladen' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Einstellungen' })).toHaveCount(0);
    // The loading-frame rounds allow the same 8 px.
    expect(Math.abs((await noteTop()) - loaded), 'the note moved').toBeLessThanOrEqual(8);
  });

  test(`at ${width} loading keeps the area and a failed read retries the list`, async ({ page }) => {
    await open(page, width);
    const measure = () =>
      phone
        ? tabsTop(page)
        : page
            .getByRole('columnheader', { name: 'Status' })
            .evaluate((cell) => cell.getBoundingClientRect().width);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const loaded = await measure();
    const filled = await page.evaluate(() => window.accountingMonths);
    await change(page, 'loading');
    await expect(page.getByRole('status', { name: 'Übergaben werden geladen' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Buchhaltung' })).toHaveAttribute('aria-current', 'page');
    await expect(rows(page)).toHaveCount(6);
    const loading = await measure();
    expect(loading, phone ? 'top of the area tabs' : 'status column width').toBe(loaded);
    await change(page, null);
    await expect(page.getByRole('alert')).toContainText('Die Übergaben konnten nicht geladen werden');
    await expect(rows(page)).toHaveCount(0);
    await expect(page.getByRole('main').getByText(summary)).toHaveCount(0);
    await page.evaluate((value) => {
      window.accountingMonths = value;
    }, filled);
    await page.getByRole('button', { name: 'Erneut versuchen' }).click();
    await expect(rows(page)).toHaveCount(4);
    await expect(page.getByRole('main').getByText(summary)).toBeVisible();
  });
}

test('the list switches to a table at 768 pixels', async ({ page }) => {
  await open(page, 767);
  await expect(page.getByRole('table')).toHaveCount(0);
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByRole('main').locator('[data-slot="list-row"]:visible')).toHaveCount(0);
});
