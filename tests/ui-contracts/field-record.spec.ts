import { jobInstructionItem, jobInstructionLabel } from '../golden/support/steps/work';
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

test('the field title keeps the goal close and leaves room for the visit', async ({ page }) => {
  await openField(page);
  const heading = page.getByRole('heading', { name: 'Wärmepumpe prüfen', exact: true });
  for (const width of [320, 375, 1280]) {
    await page.setViewportSize({ width, height: 812 });
    const spacing = await heading.evaluate((title) => {
      const status = title.previousElementSibling;
      const goal = title.nextElementSibling;
      const summary = title.parentElement;
      if (!status || !goal || !summary) throw new Error('Missing field summary');
      const box = title.getBoundingClientRect();
      return {
        before: box.top - status.getBoundingClientRect().bottom,
        line: getComputedStyle(title).lineHeight,
        goal: goal.getBoundingClientRect().top - box.bottom,
        after: getComputedStyle(summary).marginBottom,
      };
    });
    expect(spacing, `Field summary at ${width}px`).toEqual(
      width === 1280
        ? { before: 8, line: '32px', goal: 4, after: '22px' }
        : { before: 10, line: '30px', goal: 4, after: '12px' },
    );
  }
});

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

// The wide strip shares the facts row and spans both work columns. The
// previous three peer regions cannot describe a row across two of them.
async function expectWideWork(page: Page) {
  const main = page.getByRole('main');
  const facts = main.locator('[data-pattern-region="facts"]');
  const header = main.locator('[data-pattern-region="header"]');
  const strip = main.locator('[data-pattern-region="main"]').getByRole('tablist', { name: 'Einsatz' });
  const steps = main.getByText('Arbeitsschritte', { exact: true });
  const side = main.locator('[data-pattern-region="side"]');
  const material = main.getByText('Material', { exact: true });
  await expect(
    header.locator('[data-pattern-region="next"]').getByRole('button', { name: 'Einsatz abschließen' }),
  ).toBeVisible();
  await expect(
    facts.locator('[data-pattern-region="quick"]').getByRole('button', { name: 'Route' }),
  ).toBeVisible();
  await expect(side.getByRole('button', { name: 'Foto' })).toBeVisible();
  const [top, tabs, left, right, visit, stock] = await Promise.all(
    [header, strip, steps, side, facts, material].map((part) => part.boundingBox()),
  );
  if (!top || !tabs || !left || !right || !visit || !stock) throw new Error('Missing work or visit');
  expect(top.y + top.height).toBeLessThanOrEqual(tabs.y);
  expect(tabs).toMatchObject({ width: 1112, x: left.x, y: visit.y });
  expect(left).toMatchObject({ width: 532, y: tabs.y + tabs.height + 28 });
  expect(right).toMatchObject({ width: left.width, x: left.x + left.width + 48, y: left.y });
  expect(visit).toMatchObject({ width: 400, x: right.x + right.width + 48 });
  expect(stock.x).toBe(visit.x + 37);
  expect(stock.y).toBeGreaterThanOrEqual(visit.y + visit.height);
  for (const name of ['Details', 'Auftrag']) {
    await page.getByRole('tab', { name, exact: true }).click();
    await expect(side).toBeHidden();
    await expect(material).toBeHidden();
    await expect(steps).toBeHidden();
    const panel = main.locator('[data-field-tab]:visible');
    expect(await panel.boundingBox()).toMatchObject({ x: tabs.x, width: tabs.width });
  }
  await page.getByRole('tab', { name: 'Arbeitsnachweis' }).click();
}

for (const width of [320, 375, 768, 1024, 1280, 1920] as const) {
  test(`the field work at ${width} px keeps one action and preserves a draft across tabs and a direct link`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await openField(page);
    const next = page.getByRole('button', { name: 'Einsatz abschließen' });
    await expect(next).toBeVisible();
    if (width >= 768) {
      await page.getByRole('main').evaluate((main) => {
        main.style.marginInlineStart = '248px';
      });
    }
    await expectNoSidewaysOverflow(page, 'field visit and work');
    const layout = fieldRecordLayout('ready');
    if (width === 1920) await expectWideWork(page);
    else
      expect(
        await inScope(page, 'main', () =>
          layoutFindings(page, {
            pattern: layout.pattern,
            arrangement: layout[width === 1280 ? 1280 : 375],
            selected: false,
          }),
        ),
      ).toEqual([]);
    const contact = page.getByRole('main').getByText('Kontakt', { exact: true });
    await expect(contact).toBeVisible({ visible: width >= 1280 });
    if (width === 375 || width === 1280) {
      const strip = await page.getByRole('tablist').boundingBox();
      const steps = await page.getByRole('main').getByText('Arbeitsschritte', { exact: true }).boundingBox();
      const quick = await page.getByRole('button', { name: 'Route' }).boundingBox();
      if (!strip || !steps || !quick) throw new Error('Missing work or route');
      expect(steps.y - strip.y - strip.height).toBe(width === 375 ? 26 : 22);
      if (width === 375) expect(strip.y - quick.y - quick.height).toBe(22);
      else {
        const facts = await page.getByRole('main').locator('[data-pattern-region="facts"]').boundingBox();
        expect(facts).toMatchObject({ width: 300, x: strip.x + strip.width + 36 });
        expect(quick.x).toBe(strip.x + strip.width + 36 + 29);
      }
    }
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
    await page.getByRole('main').evaluate((main) => {
      main.style.removeProperty('margin-inline-start');
    });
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
