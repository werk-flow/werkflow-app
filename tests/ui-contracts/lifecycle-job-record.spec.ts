import { expect, test, type Page } from '@playwright/test';
import { appFonts } from './app-fonts';
import { nextStepPanel, openContractFixture } from './open-fixture';

async function openRecord(page: Page, state: 'loading' | 'ready') {
  await page.addInitScript((mode) => {
    window.uiContractJobRecord = mode;
    window.uiContractLifecycleSeed = {
      readiness: {
        unplannedReason: null,
        snapshot: [],
        dimensions: [
          {
            key: 'capacity',
            label: 'Kapazität & Verfügbarkeit',
            state: 'ok',
            details: ['Keine Konflikte am 15.01.2027.'],
          },
          {
            key: 'qualification',
            label: 'Qualifikationen',
            state: 'ok',
            details: ['Keine Konflikte am 15.01.2027.'],
          },
          { key: 'site', label: 'Einsatzort', state: 'ok', details: ['Werkhalle Nord'] },
          { key: 'travel', label: 'Fahrzeit', state: 'unknown', details: [] },
          {
            key: 'material',
            label: 'Material',
            state: 'warning',
            details: ['Eine Position ist nicht reserviert.'],
          },
          { key: 'tools', label: 'Werkzeuge', state: 'unknown', details: [] },
        ],
      },
    };
  }, state);
  await openContractFixture(page, 'edit-job', { stylesheet: true, extraCss: appFonts() });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

async function layout(page: Page) {
  return page.getByRole('main').evaluate((main) => {
    const boxes: Record<string, number[]> = {};
    for (const key of ['header', 'quick', 'next', 'main', 'facts']) {
      const node = main.querySelector('[data-pattern-region="' + key + '"]');
      if (!node) throw Error(key);
      const { x, y, width, height } = node.getBoundingClientRect();
      // The material and document lists precede the facts on small screens.
      boxes[key] = key === 'facts' ? [x, width] : [x, y, width, height];
    }
    return boxes;
  });
}

test('the office record holds its header, next action, readiness and visit in place as it loads', async ({
  page,
  context,
}) => {
  const ready = await context.newPage();
  await openRecord(page, 'loading');
  await openRecord(ready, 'ready');
  for (const width of [320, 375, 768, 1280, 1920]) {
    const size = { width, height: 900 };
    await page.setViewportSize(size);
    await ready.setViewportSize(size);
    const loading = await layout(page);
    const loaded = await layout(ready);
    for (const [name, box] of Object.entries(loaded)) {
      for (const [i, n] of box.entries()) {
        expect(Math.abs(n - (loading[name]?.[i] ?? NaN)), name + ' at ' + width).toBeLessThanOrEqual(8);
      }
    }
  }
});

test('one live state heads the office record and the visit keeps the dated board link', async ({ page }) => {
  await openRecord(page, 'ready');
  const main = page.getByRole('main');
  await expect(main.getByText('Nicht begonnen', { exact: true })).toHaveCount(1);
  await expect(main.getByRole('heading', { name: 'Verlauf', exact: true })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Zur Plantafel', exact: true })).toHaveAttribute(
    'href',
    '/kalender?date=2027-01-15',
  );
  await expect(main.getByRole('button', { name: 'Bearbeiten', exact: true })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Rechnung erstellen', exact: true })).toBeVisible();
  await expect(main.getByText('Startbereit', { exact: true })).toHaveCount(0);
  await expect(main.getByText('Nicht bewertet', { exact: true })).toHaveCount(2);
  await page.setViewportSize({ width: 375, height: 844 });
  await expect(main.getByRole('button', { name: 'Rechnung erstellen', exact: true })).toHaveCount(0);
  await main.getByRole('button', { name: 'Weitere Aktionen', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Rechnung erstellen', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Bearbeiten', exact: true })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Auftrag löschen', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await nextStepPanel(page).getByRole('button', { name: 'Ausführung starten', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Ausführung starten', exact: true });
  await dialog.getByRole('button', { name: 'Änderung speichern', exact: true }).click();
  await expect(main.locator('[data-job-state]').getByText('In Ausführung', { exact: true })).toBeVisible();
  await expect(main.getByText('Nicht begonnen', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => window.uiContractLifecycle.transitions)).toBe(1);
});
