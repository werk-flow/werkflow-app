import { expect, test, type Locator, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openContractFixture(page, 'return-focus', { stylesheet: true });
});

const block = (page: Page, day: string, time: RegExp) =>
  page.getByRole('region', { name: day }).getByRole('button', { name: time });

/** Opens the block's dialog from the keyboard, presses one of its buttons and waits until it is gone. */
const answerDialog = (page: Page, time: RegExp, answer: string) =>
  answerFrom(page, block(page, 'Dienstag', time), answer);

async function answerFrom(page: Page, opener: Locator, answer: string) {
  await opener.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Eintrag' });
  await dialog.getByRole('button', { name: answer, exact: true }).press('Enter');
  await expect(dialog).toBeHidden();
}

async function refresh(page: Page) {
  await page.evaluate(() => window.returnFocusRefresh?.());
}

for (const [place, deleted, neighbour] of [
  ['the next block', /06:00/, /08:00/],
  ['the block before it when only a text field follows', /10:00/, /08:00/],
] as const) {
  test(`a time block deleted by the refresh after its dialog closed hands the focus to ${place}`, async ({
    page,
  }) => {
    await answerDialog(page, deleted, 'Löschen');
    await expect(block(page, 'Dienstag', deleted)).toBeFocused();
    await refresh(page);
    await expect(block(page, 'Dienstag', deleted)).toHaveCount(0);
    await expect(block(page, 'Dienstag', neighbour)).toBeFocused();
  });
}

test('a time block that is gone before its dialog closes hands the focus to the next block', async ({
  page,
}) => {
  await answerDialog(page, /08:00/, 'Sofort löschen');
  await expect(block(page, 'Dienstag', /10:00/)).toBeFocused();
});

test('a time block moved to another day takes the focus along', async ({ page }) => {
  await answerDialog(page, /08:00/, 'Auf Mittwoch legen');
  await expect(block(page, 'Dienstag', /08:00/)).toBeFocused();
  await refresh(page);
  await expect(block(page, 'Mittwoch', /08:00/)).toBeFocused();
});

test('a deletion that arrives after the user moved on leaves the focus where they put it', async ({
  page,
}) => {
  await answerDialog(page, /08:00/, 'Löschen');
  await expect(block(page, 'Dienstag', /08:00/)).toBeFocused();
  const chosen = page.getByRole('button', { name: 'Davor' });
  await chosen.focus();
  await refresh(page);
  await expect(block(page, 'Dienstag', /08:00/)).toHaveCount(0);
  await expect(chosen).toBeFocused();
});

for (const [change, answer] of [
  ['before the refresh removes the block', 'Löschen'],
  ['while the return waits for a block that is gone', 'Sofort löschen'],
] as const) {
  test(`a tap on an empty spot ${change} keeps the focus from jumping`, async ({ page }) => {
    await page.clock.install();
    await answerDialog(page, /08:00/, answer);
    if (answer === 'Löschen') await expect(block(page, 'Dienstag', /08:00/)).toBeFocused();
    await page.getByRole('heading', { name: 'Komponentenverträge' }).click();
    if (answer === 'Löschen') await refresh(page);
    await expect(block(page, 'Dienstag', /08:00/)).toHaveCount(0);
    await page.clock.runFor(3_000);
    expect(
      await page.evaluate(() => document.activeElement === document.body),
      'The tapped page keeps the focus.',
    ).toBe(true);
  });
}

test('a tap in the millisecond in which the watch for a refresh starts keeps the focus from jumping', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-01-05T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-05T10:00:10Z'));
  // The clock stands still, so the tap gets exactly the time at which the watch started.
  await page.evaluate(() => {
    const observe = MutationObserver.prototype.observe;
    MutationObserver.prototype.observe = function (target, options) {
      observe.call(this, target, options);
      const active = document.activeElement;
      if (target !== document.body || !(active instanceof HTMLElement)) return;
      if (document.querySelector('[role="dialog"]') || !active.closest('[data-focus-key]')) return;
      MutationObserver.prototype.observe = observe;
      document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      active.blur();
      document.title = 'getippt';
    };
  });
  await answerDialog(page, /08:00/, 'Löschen');
  await page.clock.runFor(500);
  await expect(page).toHaveTitle('getippt');
  await refresh(page);
  await expect(block(page, 'Dienstag', /08:00/)).toHaveCount(0);
  await page.clock.runFor(3_000);
  expect(
    await page.evaluate(() => document.activeElement === document.body),
    'The tapped page keeps the focus.',
  ).toBe(true);
});

test('a dialog opened after a tap ended the return to a deleted block does not take that return up', async ({
  page,
}) => {
  await page.clock.install();
  await answerDialog(page, /08:00/, 'Sofort löschen');
  const heading = page.getByRole('heading', { name: 'Komponentenverträge' });
  await heading.click();
  await page.clock.runFor(3_000);
  await heading.dblclick();
  const dialog = page.getByRole('dialog', { name: 'Zeile' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.clock.runFor(3_000);
  expect(
    await page.evaluate(() => document.activeElement === document.body),
    'The tapped page keeps the focus.',
  ).toBe(true);
});

test('a list that turned from table to stacked rows behind a dialog returns the focus to the stacked row', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Tabellenzeile öffnen' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Zeile' });
  await expect(dialog).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Listenzeile öffnen' })).toBeFocused();
});

for (const [place, deleted, neighbour] of [
  ['a tab panel', 'Kupfer GmbH', 'Rohr AG'],
  ['an expanded section', 'Pumpe', 'Ventil'],
] as const) {
  test(`an entry deleted in ${place} hands the focus to the next entry, not to the button that shows it`, async ({
    page,
  }) => {
    const entry = page.getByRole('button', { name: deleted, exact: true });
    await answerFrom(page, entry, 'Löschen');
    await expect(entry).toBeFocused();
    await refresh(page);
    await expect(entry).toHaveCount(0);
    await expect(page.getByRole('button', { name: neighbour, exact: true })).toBeFocused();
  });
}

test('a text field that was locked while the dialog was open does not take the focus', async ({ page }) => {
  const entry = page.getByRole('button', { name: 'Ventil', exact: true });
  await answerFrom(page, entry, 'Löschen');
  await expect(entry).toBeFocused();
  await expect(page.getByRole('textbox', { name: 'Bemerkung' })).toBeEditable();
  await refresh(page);
  await expect(entry).toHaveCount(0);
  await expect(block(page, 'Dienstag', /06:00/)).toBeFocused();
});

test("a dialog opened from a picker's popup returns the focus to the picker", async ({ page }) => {
  const picker = page.getByRole('combobox', { name: 'Person' });
  await picker.press('Enter');
  await page.getByRole('button', { name: 'Person anlegen' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Person anlegen' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(picker).toBeFocused();
});

for (const [name, region] of [
  ['Im Kopf öffnen', 'Arbeitsschritte'],
  ['Im Nachweis öffnen', 'Nachweis'],
] as const) {
  test(`„${name}“ hands the focus to the retry of „${region}“ while its data is stale, and a later read leaves it there`, async ({
    page,
  }) => {
    const record = page.getByRole('region', { name: 'Akte' });
    const opener = record.getByRole('button', { name });
    const dialog = page.getByRole('dialog', { name: 'Zeile' });
    const read = (next: 'failed' | 'good') => page.evaluate((state) => window.returnFocusRead?.(state), next);
    await opener.press('Enter');
    await expect(dialog).toBeVisible();
    await read('failed');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    const retry = record
      .getByRole('region', { name: region })
      .getByRole('button', { name: 'Erneut versuchen' });
    await expect(retry).toBeFocused();
    await page.clock.install();
    await read('good');
    await expect(opener).toBeEnabled();
    await page.clock.runFor(3_000);
    await expect(opener).not.toBeFocused();
    // The focus stays in the record, where the retry stood.
    await expect(record.locator(':focus')).toHaveCount(1);
  });
}

/** Lets the document itself scroll, with room below the last block. */
async function makePageScroll(page: Page) {
  await page.addStyleTag({
    content:
      'html, body { height: auto !important; overflow: visible !important; } main { padding-bottom: 3000px !important; }',
  });
}

const scrollPosition = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

test('the focus that follows a deletion does not undo a wheel scroll', async ({ page }) => {
  await makePageScroll(page);
  await answerDialog(page, /08:00/, 'Löschen');
  await expect(block(page, 'Dienstag', /08:00/)).toBeFocused();
  await page.mouse.wheel(0, 1_500);
  await expect.poll(() => scrollPosition(page)).toBe(1_500);
  await refresh(page);
  await expect(block(page, 'Dienstag', /10:00/)).toBeFocused();
  expect(await scrollPosition(page), 'The page stays where the wheel left it.').toBe(1_500);
});

test('the focus that follows a deletion scrolls to its control for a keyboard user', async ({ page }) => {
  await makePageScroll(page);
  await answerDialog(page, /08:00/, 'Löschen');
  await expect(block(page, 'Dienstag', /08:00/)).toBeFocused();
  await page.mouse.wheel(0, 1_500);
  await expect.poll(() => scrollPosition(page)).toBe(1_500);
  await page.keyboard.press('PageDown');
  await expect.poll(() => scrollPosition(page)).toBeGreaterThan(1_500);
  await refresh(page);
  await expect(block(page, 'Dienstag', /10:00/)).toBeFocused();
  await expect(block(page, 'Dienstag', /10:00/)).toBeInViewport();
});

test('the focus that follows a deletion does not undo a finger that moved the page', async ({ page }) => {
  await makePageScroll(page);
  await page.clock.install();
  await answerDialog(page, /08:00/, 'Löschen');
  await expect(block(page, 'Dienstag', /08:00/)).toBeFocused();
  const session = await page.context().newCDPSession(page);
  const finger = (type: 'touchStart' | 'touchMove', y: number) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x: 600, y }] });
  await finger('touchStart', 800);
  for (let y = 700; y >= 200; y -= 100) await finger('touchMove', y);
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => scrollPosition(page)).toBeGreaterThan(400);
  const scrolled = await scrollPosition(page);
  await refresh(page);
  await expect(block(page, 'Dienstag', /08:00/)).toHaveCount(0);
  await page.clock.runFor(3_000);
  // The page may still glide on; only a jump back to the deleted block would lower the position.
  expect(await scrollPosition(page), 'The page stays where the finger moved it.').toBeGreaterThanOrEqual(
    scrolled,
  );
});
