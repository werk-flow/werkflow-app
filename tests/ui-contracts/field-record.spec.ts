import { jobInstructionItem, jobInstructionLabel } from '../golden/support/steps/work-instructions';
import { inScope } from '../../lib/testing/drift/patterns';
import { expect, test, type Page } from '@playwright/test';
import { fieldRecordLayout } from '../../lib/testing/drift/field-record-layout';
import { layoutFindings } from '../../lib/testing/drift/layout-measure';
import { measureInteractions } from '../../lib/testing/interaction-audit/measure';
import { switchScheme } from '../../lib/testing/scheme';
import { expectNoSidewaysOverflow } from '../audit/support/layout-measure';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';

async function openField(page: Page, example: 'ready' | 'refused' = 'ready') {
  await page.addInitScript((example) => {
    window.uiContractDriftLayout = { page: 'field', fault: 'live-field', example };
  }, example);
  await openContractFixture(page, 'drift-layouts', { stylesheet: true, heading: 'Wärmepumpe prüfen' });
}

test('the long job number fits beside the sidebar at 1280 px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 812 });
  await openField(page);
  await page.getByRole('main').evaluate((main) => {
    main.style.marginInlineStart = '248px';
  });
  await page.addStyleTag({ content: appFonts() });
  await page.evaluate(() => document.fonts.ready);
  const link = page.getByRole('link', { name: /^AUF-.*-LAYOUT$/ });
  await expect(link).toBeVisible();
  await expect(
    page.getByRole('main').getByRole('link', { name: 'Meine Aufträge', exact: true }),
  ).toHaveAttribute('href', '/auftraege');
  await expectNoSidewaysOverflow(page, 'field work with a long job number');
  const facts = page.getByRole('main').locator('[data-pattern-region="facts"]');
  expect(await facts.evaluate((column) => column.scrollWidth - column.clientWidth)).toBe(0);
});

test('the field action dock answers touch-down at 375 px in dark mode', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openField(page);
  await switchScheme(page, 'dark');
  const dock = page.getByRole('main').locator('[data-dock]');
  await expect(dock.getByRole('button', { name: 'Einsatz abschließen' })).toBeVisible();
  expect(
    await measureInteractions(
      page,
      { role: 'employee', id: 'employee-record', width: 375, scheme: 'dark' },
      dock,
    ),
  ).toEqual([]);
});

for (const width of [375, 768, 1280, 1920] as const) {
  test(`the field work at ${width} px keeps one action and preserves a draft across tabs and a direct link`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await openField(page);
    const next = page.getByRole('button', { name: 'Einsatz abschließen' });
    await expect(next).toBeVisible();
    const layout = fieldRecordLayout('ready');
    expect(
      await inScope(page, 'main', () =>
        layoutFindings(page, {
          pattern: layout.pattern,
          arrangement: layout[width === 768 ? 375 : width],
          selected: false,
        }),
      ),
    ).toEqual([]);
    const contact = page.getByRole('main').getByText('Kontakt', { exact: true });
    await expect(contact).toBeVisible({ visible: width >= 1280 });
    const draft = page.getByRole('textbox', { name: 'Notiz' });
    await draft.fill('Druck geprüft');
    await page.getByRole('tab', { name: 'Auftrag', exact: true }).click();
    await expect(draft).toBeHidden();
    await expect(next).toBeVisible();
    await expect(page.getByRole('button', { name: 'Arbeitszeit beenden' })).toBeVisible();
    await page.evaluate(() => {
      location.hash = 'anlage-1';
    });
    await expect(page.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('main').locator('#anlage-1')).toBeFocused();
    await expect(contact).toBeVisible();
    await page.getByRole('tab', { name: 'Arbeitsnachweis' }).click();
    await next.focus();
    const originalAction = await next.elementHandle();
    await page.setViewportSize({ width: width === 375 ? 1920 : 375, height: 812 });
    await expect(contact).toBeVisible({ visible: width === 375 });
    await expect(next).toBeVisible();
    await expect(next).toBeFocused();
    expect(await next.evaluate((button, original) => button === original, originalAction)).toBe(true);
    await expect(draft).toHaveValue('Druck geprüft');
  });
}

test('a same-job search link reveals equipment when Next changes the fragment without hashchange', async ({
  page,
}) => {
  await openField(page);
  await page.evaluate(() => {
    const hit = document.createElement('a');
    hit.href = '#anlage-1';
    hit.textContent = 'Zur Anlage';
    hit.onclick = (event) => {
      event.preventDefault();
      requestAnimationFrame(() => history.pushState(null, '', hit.href));
      hit.remove();
    };
    document.body.prepend(hit);
  });
  await page.getByRole('link', { name: 'Zur Anlage' }).click();
  await expect(page.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('main').locator('#anlage-1')).toBeFocused();
});

test('the field checklist keeps attribution in order outside its checkboxes', async ({ page }) => {
  await openField(page, 'refused');
  await expect(page.getByRole('region', { name: 'Arbeitsschritte' })).not.toContainText('Erstellt von');
  const history = page.getByRole('list', { name: 'Verlauf der Arbeitsschritte' });
  await expect(history).toBeVisible();
  for (const label of ['Absperrventil prüfen', 'Leitung entleeren']) {
    await expect(jobInstructionLabel(jobInstructionItem(page, label), label)).toBeVisible();
  }
  await expect(history.getByRole('listitem')).toHaveText([
    /Absperrventil prüfen.*Erstellt von Anne.*Zuletzt offen von Otto/,
    /Leitung entleeren.*Erstellt von Anne.*Zuletzt offen von Otto/,
  ]);
});

test('a link to equipment that failed to load focuses the error and exposes its retry', async ({ page }) => {
  await openField(page, 'refused');
  await page.evaluate(() => {
    location.hash = 'anlage-1';
  });
  await expect(page.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('alert')).toBeFocused();
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.getByRole('main').locator('#anlage-1')).toBeVisible();
});
