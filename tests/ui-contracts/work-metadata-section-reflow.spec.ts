import { expect, test, type Locator, type Page } from '@playwright/test';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

const phone = { width: 375, height: 812 };
const desktop = { width: 1280, height: 800 };
const wide = { width: 1920, height: 1080 };

async function openFacts(page: Page) {
  await page.setViewportSize(phone);
  await page.addInitScript(() => {
    window.uiContractDriftLayout = { page: 'record', example: 'field-types' };
  });
  // Give the work column a long record and leave room for the dock outside the scroll body.
  await openContractFixture(page, 'drift-layouts', {
    heading: 'Heizkörper im Dachgeschoss bleiben kalt',
    stylesheet: true,
    extraCss: `${appFonts()} main { padding-bottom: 116px } [data-pattern-region="main"] { min-height: 1600px }`,
  });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  return page.getByRole('region', { name: 'Kunde', exact: true });
}

async function visibleInRecord(control: Locator) {
  return control.evaluate((node) => {
    const body = node.closest('[data-page-body]');
    const header = body?.querySelector('[data-page-header]');
    if (!body || !header) throw new Error('Missing record frame');
    const box = node.getBoundingClientRect();
    const frame = body.getBoundingClientRect();
    return {
      aboveHeader: box.top < Math.max(frame.top, header.getBoundingClientRect().bottom),
      belowBody: box.bottom > frame.bottom,
    };
  });
}

test('the same compact draft stays in view through every record fold without another key', async ({
  page,
}) => {
  const facts = await openFacts(page);
  await facts.getByRole('link').focus();
  await page.keyboard.press('Tab');
  await expect(facts.getByRole('button', { name: 'Name bearbeiten' })).toBeFocused();
  await page.keyboard.press('Enter');
  const input = facts.getByRole('textbox');
  await expect(input).toBeFocused();
  await page.keyboard.type(' Nord');
  await page.keyboard.press('Shift+ArrowLeft');
  const original = await input.elementHandle();
  for (const viewport of [desktop, wide, phone]) {
    await page.setViewportSize(viewport);
    await expect
      .poll(() => visibleInRecord(input), { message: String(viewport.width) })
      .toEqual({
        aboveHeader: false,
        belowBody: false,
      });
    expect(await original.evaluate((node) => document.activeElement === node)).toBe(true);
    await expect(input).toHaveValue('Anna Beispiel Nord');
    expect(
      await input.evaluate((node: HTMLInputElement) => [
        node.selectionStart,
        node.selectionEnd,
        node.selectionDirection,
      ]),
    ).toEqual([17, 18, 'backward']);
  }
  await page.keyboard.press('Enter');
  await expectHeldWrite(page, 'metadata');
  await answerHeldWrite(page, null);
  await expect(facts.getByText('Anna Beispiel Nord')).toBeVisible();
});

for (const label of ['Datum', 'Uhrzeit', 'Art']) {
  test(`the compact ${label} control stays visible and can be cancelled after resizing`, async ({ page }) => {
    const facts = await openFacts(page);
    const pencil = facts.getByRole('button', { name: `${label} bearbeiten` });
    await pencil.press('Enter');
    const group = facts.getByRole('group', { name: label, exact: true });
    const control = group.getByRole(label === 'Art' ? 'combobox' : 'group');
    await expect(control).toBeFocused();
    for (const viewport of [desktop, wide, phone]) {
      await page.setViewportSize(viewport);
      await expect.poll(() => visibleInRecord(control)).toEqual({ aboveHeader: false, belowBody: false });
      await expect(control).toBeFocused();
    }
    await group.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(pencil).toBeVisible();
  });
}

async function scrollPosition(input: Locator) {
  return input.evaluate(async (node) => {
    // Let the browser deliver resize observations before checking that the scroll position held.
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return node.closest('[data-page-body]')?.scrollTop;
  });
}

test('typing, a visible resize, manual scrolling and a blurred editor leave the reader in place', async ({
  page,
}) => {
  const facts = await openFacts(page);
  await facts.getByRole('button', { name: 'Name bearbeiten' }).press('Enter');
  const input = facts.getByRole('textbox');
  await expect(input).toBeFocused();
  await input.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  const position = await scrollPosition(input);
  await page.keyboard.type(' Nord');
  expect(await scrollPosition(input)).toBe(position);
  await page.setViewportSize({ ...phone, width: 380 });
  expect(await scrollPosition(input)).toBe(position);
  await input.evaluate((node) => node.closest('[data-page-body]')?.scrollTo(0, 0));
  expect(await scrollPosition(input)).toBe(0);
  await expect(input).toBeFocused();
  await input.blur();
  await page.setViewportSize({ ...phone, width: 385 });
  expect(await scrollPosition(input)).toBe(0);
  await expect(input).not.toBeFocused();
});

test('a width change uncovers a field partially behind the sticky phone header', async ({ page }) => {
  const facts = await openFacts(page);
  await facts.getByRole('button', { name: 'Name bearbeiten' }).press('Enter');
  const input = facts.getByRole('textbox');
  await expect(input).toBeFocused();
  await page.keyboard.type(' Nord');
  // A shorter screen leaves enough scroll range below the field to hide its top edge.
  await page.setViewportSize({ width: 375, height: 580 });
  await input.evaluate((node) => {
    node.closest('[data-page-body]')?.scrollBy(0, node.getBoundingClientRect().top - 40);
  });
  expect(await visibleInRecord(input)).toEqual({ aboveHeader: true, belowBody: false });
  await page.setViewportSize({ width: 380, height: 580 });
  await expect.poll(() => visibleInRecord(input)).toEqual({ aboveHeader: false, belowBody: false });
  await page.keyboard.press('Escape');
  await expect(facts.getByText('Anna Beispiel')).toBeVisible();
});
