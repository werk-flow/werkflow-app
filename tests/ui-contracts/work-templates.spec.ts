import { expect, test, type Page } from '@playwright/test';
import { frameBreaches } from '@/lib/testing/skeleton-geometry/geometry';
import {
  startSkeletonGeometry,
  readSkeletonGeometry,
  stopSkeletonGeometry,
} from '@/lib/testing/skeleton-geometry/recorder';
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

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`the template list holds its regions and a single create action at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openTemplates(page);
    await startSkeletonGeometry(page);
    const loading = await readSkeletonGeometry(page);
    await page.evaluate(() => window.showTemplateRows());
    await expect(page.getByRole('button', { name: 'Wartung', exact: true })).toBeVisible();
    expect(frameBreaches(loading, await readSkeletonGeometry(page))).toEqual([]);
    await expect(page.getByRole('table')).toHaveCount(width >= 1280 ? 1 : 0);
    await stopSkeletonGeometry(page);
    await expect(page.getByRole('link', { name: 'Arbeitsvorlagen', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByRole('link', { name: 'Aufträge', exact: true })).toHaveAttribute(
      'href',
      '/auftraege',
    );
    await expect(page.getByRole('button', { name: 'Vorlage', exact: true })).toHaveCount(1);
    if (width < 768) {
      const refresh = page.getByRole('button', { name: 'Tabelle aktualisieren', exact: true });
      const hitHeight = await refresh.evaluate((button) => {
        const { x, width, top, height } = button.getBoundingClientRect();
        return Array.from({ length: height }, (_, i) =>
          button.contains(document.elementFromPoint(x + width / 2, top + i + 0.5)),
        ).filter(Boolean).length;
      });
      expect(hitHeight, 'the route tabs must leave the entire refresh target usable').toBe(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test('template counts overlap for a published draft and follow the target, description search and reset', async ({
  page,
}) => {
  await openTemplates(page);
  await page.evaluate(() => window.showTemplateRows());
  const search = page.getByRole('textbox', { name: 'Arbeitsvorlagen suchen' });
  const tab = (name: string) => page.getByRole('tab', { name, exact: true });
  await expect(tab('Aktive Vorlagen 2')).toHaveAttribute('aria-selected', 'true');
  await expect(tab('Veröffentlicht 2')).toBeVisible();
  await expect(tab('Archiv 1')).toBeVisible();
  await page.getByRole('button', { name: 'Ziel: Alle', exact: true }).click();
  await page.getByRole('radio', { name: 'Nur Projekte' }).check();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Ziel: Nur Projekte', exact: true })).toBeFocused();
  await expect(tab('Veröffentlicht 1')).toBeVisible();
  await expect(tab('Archiv 0')).toBeVisible();
  await search.fill('  RÄUME ');
  await tab('Entwürfe 1').click();
  await expect(page.getByRole('button', { name: 'Ausbau', exact: true })).toBeVisible();
  await tab('Veröffentlicht 1').click();
  await expect(page.getByRole('main').getByText('1 Arbeitsvorlage', { exact: true })).toBeVisible();
  await search.fill('fehlt');
  await page.getByRole('button', { name: 'Filter zurücksetzen' }).click();
  await expect(search).toHaveValue('');
  await expect(tab('Aktive Vorlagen 2')).toHaveAttribute('aria-selected', 'true');
});

test('phone Ziel applies a choice beside search in one press and restores focus on selection and clear', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openTemplates(page);
  await page.evaluate(() => window.showTemplateRows());
  const trigger = page.getByRole('button', { name: /^Ziel: (Alle|Nur Projekte)$/ });
  const search = page.getByRole('textbox', { name: 'Arbeitsvorlagen suchen' });
  await expect(trigger).toHaveCSS('height', '44px');
  expect((await trigger.boundingBox())?.y).toBe((await search.boundingBox())?.y);
  await trigger.click();
  const option = page.getByRole('menuitemradio', { name: 'Nur Projekte' });
  await option.click();
  await expect(option).toBeHidden();
  await expect(trigger).toHaveAccessibleName('Ziel: Nur Projekte');
  await expect(trigger).toBeFocused();
  await expect(page.getByRole('button', { name: 'Ausbau', exact: true })).toBeVisible();
  const job = page.getByRole('button', { name: 'Wartung', exact: true });
  await expect(job).toHaveCount(0);
  await page.getByRole('button', { name: 'Ziel: Nur Projekte entfernen' }).click();
  await expect(trigger).toBeFocused();
  await expect(job).toBeVisible();
});

test('at 320 px each status fits beside its name and the target stays below', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await openTemplates(page);
  await page.evaluate(() => window.showTemplateRows());
  for (const [name, status, target] of [
    ['Wartung', 'Version 2', 'Auftrag'],
    ['Ausbau', 'Entwurf', 'Projekt'],
    ['Altbau', 'Archiviert', 'Auftrag'],
  ] as const) {
    if (name === 'Altbau') await page.getByRole('tab', { name: /^Archiv/ }).click();
    const title = await page.getByRole('button', { name, exact: true }).boundingBox();
    const row = page.getByRole('main').locator('[data-slot="list-row"]').filter({ hasText: name });
    const state = row.getByText(status, { exact: true });
    expect(await state.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const pill = await state.boundingBox();
    const badge = await row.getByText(target, { exact: true }).boundingBox();
    if (!title || !pill || !badge) throw new Error(`Missing template metadata for ${name}`);
    expect(pill.x).toBeGreaterThanOrEqual(title.x + title.width);
    expect(Math.abs(pill.y + pill.height / 2 - title.y - title.height / 2)).toBeLessThan(1);
    expect(pill.x + pill.width).toBeLessThanOrEqual(320);
    expect(badge.y).toBeGreaterThanOrEqual(pill.y + pill.height);
  }
});

test('desktop Öffnen appears on row hover and keyboard focus and opens exactly once', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTemplates(page);
  await page.evaluate(() => window.showTemplateRows());
  const row = page.getByRole('row').filter({ hasText: 'Wartung' });
  const open = row.getByRole('button', { name: 'Öffnen', exact: true });
  await expect(open).toHaveCSS('opacity', '0');
  await row.hover();
  await expect(open).toHaveCSS('opacity', '1');
  await expect(open).toHaveCSS('height', '30px');
  await expect(open).toHaveCSS('border-top-width', '1px');
  await page.getByRole('heading', { name: 'Arbeitsvorlagen', exact: true }).hover();
  await expect(open).toHaveCSS('opacity', '0');
  await row.getByRole('button', { name: 'Wartung', exact: true }).focus();
  await expect(open).toHaveCSS('opacity', '1');
  await page.keyboard.press('Tab');
  await expect(open).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => window.templateOpens)).toEqual(['job']);
});

test.describe('touch desktop', () => {
  test.use({ hasTouch: true, viewport: { width: 1280, height: 900 } });
  test('Öffnen is available without hover and keeps restore separate', async ({ page }) => {
    await openTemplates(page);
    await page.evaluate(() => window.showTemplateRows());
    await page.getByRole('tab', { name: /^Archiv/ }).tap();
    const open = page.getByRole('button', { name: 'Öffnen', exact: true });
    await expect(open).toHaveCSS('opacity', '1');
    await open.tap();
    await page.getByRole('button', { name: 'Arbeitsvorlage reaktivieren' }).tap();
    expect(await page.evaluate(() => [window.templateOpens, window.templateArchives])).toEqual([
      ['archive'],
      [['archive', false]],
    ]);
  });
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
});
