import { expect, test, type Page } from '@playwright/test';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';
import { TEMPLATE_LOAD_FAILURE } from '@/components/arbeitsvorlagen/template-list-frame';

async function openTemplates(page: Page) {
  await openContractFixture(page, 'work-templates', {
    stylesheet: true,
    // The tablet's 248 px sidebar stays beside the page.
    extraCss: appFonts() + '@media (width: 768px) {main {width: 520px}}',
    heading: 'Arbeitsvorlagen',
  });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

test('a published template with a draft counts as draft and as published', async ({ page }) => {
  await openTemplates(page);
  await page.evaluate(() => window.showTemplateRows());
  const tab = (name: string) => page.getByRole('tab', { name, exact: true });
  await expect(tab('Aktive Vorlagen 2')).toHaveAttribute('aria-selected', 'true');
  await expect(tab('Veröffentlicht 2')).toBeVisible();
  await expect(tab('Archiv 1')).toBeVisible();
  await tab('Entwürfe 1').click();
  await expect(page.getByRole('row').filter({ hasText: 'Ausbau' })).toContainText('Entwurf');
});

test('„Filter zurücksetzen“ shows every active template again, and „Öffnen“ only opens one', async ({
  page,
}) => {
  await openTemplates(page);
  await page.evaluate(() => window.showTemplateRows());
  const search = page.getByRole('textbox', { name: 'Arbeitsvorlagen suchen' });
  const row = (name: string) => page.getByRole('row').filter({ hasText: name });
  await page.getByRole('button', { name: 'Ziel: Alle', exact: true }).click();
  await page.getByRole('radio', { name: 'Nur Projekte' }).check();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tab', { name: 'Archiv 0', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Veröffentlicht 1', exact: true }).click();
  await search.fill('  RÄUME  ');
  await expect(row('Ausbau')).toBeVisible();
  await expect(page.getByRole('main').getByText('1 Arbeitsvorlage', { exact: true })).toBeVisible();
  await search.fill('fehlt');
  await expect(page.getByRole('main').getByText('0 Arbeitsvorlagen', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByRole('tab', { name: 'Aktive Vorlagen 2', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(row('Ausbau')).toBeVisible();
  const open = row('Wartung').getByRole('button', { name: 'Öffnen', exact: true });
  await row('Wartung').getByRole('button', { name: 'Wartung', exact: true }).press('Tab');
  await expect(open).toBeFocused();
  await open.click();
  await expect.poll(() => page.evaluate(() => window.templateOpens)).toEqual(['job']);
  expect(await page.evaluate(() => window.templateArchives)).toEqual([]);
});

test('on a phone „Ziel“ filters by the pressed choice and its clear shows every template again', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openTemplates(page);
  await page.evaluate(() => window.showTemplateRows());
  const trigger = page.getByRole('button', { name: /^Ziel: (Alle|Nur Projekte)$/ });
  const job = page.getByRole('button', { name: 'Wartung', exact: true });
  await expect(job).toBeVisible();
  await trigger.click();
  await page.getByRole('menuitemradio', { name: 'Nur Projekte', exact: true }).click();
  await expect(trigger).toHaveAccessibleName('Ziel: Nur Projekte');
  await expect(trigger).toBeFocused();
  await expect(page.getByRole('button', { name: 'Ausbau', exact: true })).toBeVisible();
  await expect(job).toHaveCount(0);
  await page.getByRole('button', { name: 'Ziel: Nur Projekte entfernen' }).click();
  await expect(trigger).toBeFocused();
  await expect(job).toBeVisible();
});

for (const width of [375, 1280]) {
  test(`template actions stay separate and a failed refresh keeps the rows until retry at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openTemplates(page);
    await page.evaluate(() => window.showTemplateRows());
    await page.getByRole('textbox', { name: 'Arbeitsvorlagen suchen' }).fill('Wartung');
    const name = page.getByRole('button', { name: 'Wartung', exact: true });
    await name.press('Enter');
    if (width === 375) await expect(page.getByRole('button', { name: 'Öffnen', exact: true })).toHaveCount(0);
    await page
      .getByRole('main')
      .getByText('Keine Beschreibung', { exact: true })
      .filter({ visible: true })
      .click();
    const archive = page.getByRole('button', { name: 'Arbeitsvorlage archivieren' });
    if (width === 375) {
      await expect(archive).toHaveCSS('width', '44px');
      await expect(archive).toHaveCSS('height', '44px');
    }
    await archive.click();
    const failure = page.getByRole('alert');
    await expect(failure).toContainText('Der Archivstatus konnte nicht geändert werden.');
    await failure.getByRole('button', { name: 'Hinweis schließen' }).click();
    expect(await page.evaluate(() => [window.templateOpens, window.templateArchives])).toEqual([
      ['job', 'job'],
      [['job', true]],
    ]);
    await page.evaluate(() => {
      window.templateFailure = true;
    });
    await page.getByRole('button', { name: 'Tabelle aktualisieren' }).click();
    const retry = page.getByRole('button', { name: 'Erneut versuchen' });
    await expect(retry).toBeVisible();
    const locked = page.getByRole('main').locator('[data-stale] [inert]');
    await expect(locked.getByText('Wartung', { exact: true }).filter({ visible: true })).toBeVisible();
    await page.evaluate(() => {
      window.templateFailure = false;
    });
    await retry.click();
    await expect(locked).toHaveCount(0);
    await expect(name).toBeEnabled();
    await expect(retry).toHaveCount(0);
  });
}

test('an initial failure offers retry without a false empty state, a later failure keeps an open dialog', async ({
  page,
}) => {
  await openTemplates(page);
  await page.evaluate(() => window.showTemplateRows(true));
  await expect(page.getByRole('main').getByText(TEMPLATE_LOAD_FAILURE, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  const create = page.getByRole('button', { name: 'Vorlage', exact: true });
  await expect(create).toHaveCount(0);
  await page.evaluate(() => window.showTemplateRows());
  await create.click();
  const name = page.getByRole('textbox', { name: 'Name' });
  await name.fill('Montage');
  await page.evaluate(() => window.showTemplateRows(true));
  await expect(name).toHaveValue('Montage');
  await page.evaluate(() => window.showTemplateRows());
  await expect(name).toHaveValue('Montage');
});

test('route recovery keeps outdated rows inert until the live reader confirms the archive', async ({
  page,
}) => {
  await openTemplates(page);
  await page.evaluate(() => window.showTemplateRows());
  const job = page.getByRole('button', { name: 'Wartung', exact: true });
  await expect(job).toBeVisible();
  await page.evaluate(() => window.showTemplateRows(true));
  const locked = page.getByRole('main').locator('[data-stale] [inert]');
  await expect(locked).toBeVisible();
  await page.evaluate(() => {
    window.templateArchived = true;
    window.templateFailure = true;
    window.showTemplateRows();
  });
  await expect.poll(() => page.evaluate(() => window.templateReads)).toBe(1);
  await expect(locked).toBeVisible();
  await page.evaluate(() => {
    window.templateFailure = false;
  });
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(locked).toHaveCount(0);
  await expect(job).toHaveCount(0);
  await page.getByRole('tab', { name: 'Archiv 2', exact: true }).click();
  await expect(job).toBeEnabled();
  const archived = page.getByRole('row').filter({ has: job });
  await expect(archived.getByText('Archiviert', { exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.templateDetailAnswers = true;
  });
  await archived.getByRole('button', { name: 'Öffnen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.templateOpens)).toEqual(['job']);
  const editor = page.getByRole('dialog', { name: 'Wartung · Version 2', exact: true });
  await expect(editor).toBeVisible();
  await expect(editor.getByRole('textbox', { name: 'Name' })).toHaveValue('Wartung');
  expect(await page.evaluate(() => window.templateArchives)).toEqual([]);
});
