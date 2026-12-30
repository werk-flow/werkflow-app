import { expect, test, type Page } from '@playwright/test';
import { UNDATED_COUNT_FAILED, PREVIEW_FAILED } from '@/components/auftraege/work-list-copy';
import { openContractFixture } from './open-fixture';

async function openOffice(page: Page, width: number, failedCount = false) {
  await page.setViewportSize({ width, height: 950 });
  await page.addInitScript((failed) => {
    window.workerListContract = true;
    window.officeListContract = true;
    window.projectListContract = true;
    window.failedWorkCount = failed;
  }, failedCount);
  await openContractFixture(page, 'job-list-filters', {
    stylesheet: true,
    heading: 'Aktuelle Aufträge und Projekte',
  });
  await expect(page.getByRole('heading', { name: 'Aufträge', exact: true })).toBeVisible();
}

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`office navigation, create and the global undated list at ${width} px`, async ({ page }) => {
    await openOffice(page, width);
    await expect(page.getByRole('link', { name: 'Arbeitsvorlagen', exact: true })).toHaveAttribute(
      'href',
      '/arbeitsvorlagen',
    );
    await expect(
      page
        .getByRole('main')
        .locator('[data-pattern-region="primary"]')
        .getByRole('button', { name: 'Auftrag', exact: true }),
    ).toBeVisible();
    const plan = page.getByRole('link', { name: '7 ohne Termin Planen' });
    await expect(plan).toHaveAttribute('href', '/auftraege?active_undated=1');
    await expect(page.getByRole('link', { name: '1 unterbrochen Ansehen' })).toHaveAttribute(
      'href',
      '/auftraege?active_status=interrupted',
    );
    await expect(page.getByRole('link', { name: '1 in Ausführung Im Kalender' })).toHaveAttribute(
      'href',
      '/kalender',
    );
    const pane = page.getByRole('complementary');
    if (width < 1920) {
      await expect(pane).toHaveCount(0);
      expect(await page.evaluate(() => window.workPreviewReads)).toEqual([]);
    } else {
      await expect(pane).toContainText('Bauleitung Kim Muster');
      await expect(pane).toContainText('Musterweg 1');
      await expect(pane).not.toContainText('Interne Notiz');
    }
  });
}

test('the wide office preview groups address and lead directly below the metadata', async ({ page }) => {
  await openOffice(page, 1920);
  const pane = page.getByRole('complementary');
  await expect(pane.getByRole('paragraph')).toHaveText(['Musterweg 1', 'Bauleitung Kim Muster']);
  const geometry = await pane.evaluate((preview) => {
    const meta = preview.querySelector('div:has(> [data-slot="badge"])');
    const [address, lead] = preview.querySelectorAll('p');
    if (!meta || !address || !lead) throw new Error('Missing preview metadata, address or lead');
    const gap = (above: Element, below: Element) =>
      below.getBoundingClientRect().top - above.getBoundingClientRect().bottom;
    return {
      metadataToAddress: gap(meta, address),
      addressToLead: gap(address, lead),
      icons: Array.from(preview.querySelectorAll('p svg'), (icon) => {
        const { width, height } = icon.getBoundingClientRect();
        return [width, height];
      }),
    };
  });
  expect(geometry).toEqual({
    metadataToAddress: 14,
    addressToLead: 10,
    icons: [
      [15, 15],
      [15, 15],
    ],
  });
});

for (const width of [375, 1280, 1920]) {
  test(`an office read failure keeps desktop headings and one retry at ${width} px`, async ({ page }) => {
    await openOffice(page, width);
    const main = page.getByRole('main');
    await page.evaluate(() => window.failWorkRead('active'));
    await expect(main.getByRole('alert')).toContainText('Aufträge konnten nicht geladen werden');
    await expect(main).not.toContainText('Heizkörper entlüften');
    const headers = main.getByRole('columnheader');
    if (width === 375) {
      await expect(headers).toHaveCount(0);
    } else {
      await expect(headers.filter({ hasText: 'Auftrag' })).toBeVisible();
      await expect(headers.filter({ hasText: 'Status' })).toBeVisible();
      await expect(headers.getByRole('button')).toHaveCount(0);
      await expect(main.getByRole('row')).toHaveCount(1);
    }
    await main.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
    expect(await page.evaluate(() => window.uiContractServices.navigation)).toContain('refresh');
  });
}

test('a failed count preserves the list and never claims that no entries need scheduling', async ({
  page,
}) => {
  await openOffice(page, 1280, true);
  await expect(page.getByRole('alert')).toContainText(UNDATED_COUNT_FAILED);
  await expect(page.getByRole('row').filter({ hasText: 'Heizkörper entlüften' })).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText('0 ohne Termin');
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toContain('refresh');
});
test('a failed office preview retries locally and never leaves old facts on another row', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.failWorkPreview = true;
  });
  await openOffice(page, 1920);
  const pane = page.getByRole('complementary');
  await expect(pane.getByRole('alert')).toContainText(PREVIEW_FAILED);
  await pane.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(pane).toContainText('Bauleitung Kim Muster');
  await page
    .getByRole('row')
    .filter({ hasText: 'Heizkörper entlüften' })
    .getByRole('cell')
    .filter({ hasText: 'Unterbrochen' })
    .click();
  await expect(pane).toContainText('Hafenweg 12');
  await expect(pane).not.toContainText('Bauleitung Kim Muster');
  await expect(pane).not.toContainText('Musterweg 1');
  expect(await page.evaluate(() => window.workPreviewReads)).toEqual(['project', 'project', 'job']);
  expect(await page.evaluate(() => window.uiContractServices.navigation)).not.toContain('refresh');
});

test('a later count failure keeps the last figure inert without blocking the new rows', async ({ page }) => {
  await openOffice(page, 1280);
  await expect(page.getByRole('link', { name: '7 ohne Termin Planen' })).toBeVisible();
  await page.evaluate(() => {
    window.failedWorkCount = true;
  });
  await page.getByRole('button', { name: 'Neu zugeteilt' }).click();
  const stale = page.getByRole('main').locator('[data-stale]');
  await expect(stale.locator('[inert]')).toContainText(/7\s*ohne Termin/);
  await expect(stale.locator('[inert]')).not.toContainText(/Ansehen|Im Kalender/);
  await expect(page.getByRole('link', { name: '0 unterbrochen Ansehen' })).toHaveAttribute(
    'href',
    '/auftraege?active_status=interrupted',
  );
  await expect(page.getByRole('link', { name: '1 in Ausführung Im Kalender' })).toHaveAttribute(
    'href',
    '/kalender',
  );
  await expect(page.getByRole('row').filter({ hasText: 'Pumpe prüfen' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Heizkörper entlüften' })).toHaveCount(0);
  await stale.getByRole('button', { name: 'Erneut versuchen' }).click();
  expect(await page.evaluate(() => window.uiContractServices.navigation)).toContain('refresh');
});

test('the open preview follows lead changes and keeps stale facts until retry', async ({ page }) => {
  await openOffice(page, 1920);
  const pane = page.getByRole('complementary');
  await expect(pane).toContainText('Bauleitung Kim Muster');
  await page.evaluate(() => {
    window.workLead = 'Lou Beispiel';
    window.calendarContract.emit('work_leads', { project_id: 'project' });
  });
  await expect(pane).toContainText('Bauleitung Lou Beispiel');
  await page.evaluate(() => {
    window.failWorkPreview = true;
    window.calendarContract.emit('client_sites');
  });
  await expect(pane.locator('[inert]')).toContainText('Musterweg 1');
  await pane.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(pane.locator('[inert]')).toHaveCount(0);
  await expect(pane).toContainText('Bauleitung Lou Beispiel');
});

test('a job waiting for the saved version cannot reopen the preview on a different row', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractSavedRelations = true;
    window.uiContractWarnings = {
      warning: 'qualification',
      downloads: 'work',
      reasons: [],
      createdNumbers: [],
    };
  });
  await openOffice(page, 1920);
  const pane = page.getByRole('complementary');
  await pane.getByRole('button', { name: 'Vorschau schließen' }).click();
  await page
    .getByRole('row')
    .filter({ hasText: 'Heizkörper entlüften' })
    .getByRole('button', { name: 'Aktionen öffnen' })
    .click();
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).click();
  const form = page.getByRole('dialog', { name: 'Auftrag bearbeiten' });
  await form.getByRole('textbox', { name: 'Titel', exact: true }).fill('Pumpe erneuern');
  await form.getByRole('button', { name: 'Speichern', exact: true }).click();
  await page.getByRole('textbox', { name: 'Kurze Begründung' }).fill('Abgesprochen');
  await page.getByRole('button', { name: 'Trotz Hinweis zuweisen' }).click();
  const row = page.getByRole('row').filter({ hasText: 'Pumpe erneuern' });
  await expect(row).toHaveAttribute('data-unconfirmed', '');
  await expect(pane).toHaveCount(0);
  await row.getByRole('cell').filter({ hasText: 'Nicht begonnen' }).click();
  await expect(pane).toHaveCount(0);
});
