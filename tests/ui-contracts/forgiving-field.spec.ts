import { expect, test, type Locator, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

const WRONG_IBAN = 'DE88 3704 0044 0532 0130 00';
const RIGHT_IBAN = 'DE89 3704 0044 0532 0130 00';

test.beforeEach(async ({ page }) => {
  await openContractFixture(page, 'forgiving-field');
});

test('a typed field normalizes its value when it is left, and the caller receives it', async ({ page }) => {
  const phone = page.getByRole('textbox', { name: 'Telefon' });
  await phone.fill('0171/123-45.67');
  await expect(phone).toHaveValue('0171/123-45.67');
  await phone.blur();
  await expect(phone).toHaveValue('0171 123 45 67');
  await expect(page.getByTestId('phone-state')).toHaveText('0171 123 45 67');
  await expect(phone).toHaveAttribute('type', 'tel');
});

test('a problem shows when the field is left, never while typing, and leaves once the value is right', async ({
  page,
}) => {
  const iban = page.getByRole('textbox', { name: 'IBAN' });
  await iban.fill(WRONG_IBAN);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await iban.blur();
  await expect(page.getByRole('alert')).toHaveText('Diese IBAN stimmt nicht. Prüf sie bitte noch mal.');
  await expect(iban).toHaveAttribute('aria-invalid', 'true');

  await iban.fill('DE89 3704 0044 0532 0130 00');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(iban).not.toHaveAttribute('aria-invalid');
});

test.describe('a press that leaves a wrong field', () => {
  test.use({ hasTouch: true });
  const bankForm = (page: Page): Locator => page.getByRole('region', { name: 'Bankverbindung', exact: true });
  const account = (page: Page): Locator => bankForm(page).getByRole('textbox', { name: 'Konto' });
  const save = (page: Page): Locator =>
    bankForm(page).getByRole('button', { name: 'Bankverbindung speichern' });
  const problem = (page: Page): Locator => bankForm(page).getByRole('alert');
  async function pointAt(target: Locator): Promise<{ x: number; y: number }> {
    const box = await target.boundingBox();
    if (!box) throw new Error('The target has no box.');
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  test.beforeEach(async ({ page }) => {
    await openContractFixture(page, 'forgiving-field', { stylesheet: true });
  });

  for (const width of [375, 1280]) {
    for (const press of ['mouse', 'finger'] as const) {
      test(`the ${press} reaches the button below it at ${width} px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await account(page).fill(WRONG_IBAN);
        await save(page).scrollIntoViewIfNeeded();
        const { x, y } = await pointAt(save(page));
        if (press === 'mouse') await page.mouse.click(x, y);
        else await page.touchscreen.tap(x, y);

        await expect(bankForm(page).getByLabel('Antworten')).toHaveText('Abgelehnt');
        await expect(account(page)).toBeFocused();
        await expect(problem(page)).toHaveText('Diese IBAN stimmt nicht. Prüf sie bitte noch mal.');
      });
    }
  }

  test('a finger that scrolls from the button leaves the field alone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 500 });
    await account(page).fill(WRONG_IBAN);
    await save(page).scrollIntoViewIfNeeded();
    const { x, y } = await pointAt(save(page));
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (const moved of [40, 80, 120])
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + moved }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect((await pointAt(save(page))).y).toBeGreaterThan(y);
    await expect(account(page)).toBeFocused();
    await expect(problem(page)).toHaveCount(0);

    await page.keyboard.press('Tab');
    await expect(problem(page)).toHaveText('Diese IBAN stimmt nicht. Prüf sie bitte noch mal.');
  });

  for (const [place, target] of [
    ['on the page', (page: Page) => bankForm(page).getByRole('heading')],
    // The browser sends no `mouseup` there.
    ['on a disabled field', (page: Page) => bankForm(page).getByRole('textbox', { name: 'Bank' })],
  ] as const) {
    test(`the problem waits for a release ${place}, and the next one does not wait`, async ({ page }) => {
      await account(page).fill(WRONG_IBAN);
      await save(page).scrollIntoViewIfNeeded();
      const from = await pointAt(save(page));
      const to = await pointAt(target(page));
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await expect(account(page)).not.toBeFocused();
      await expect(problem(page)).toHaveCount(0);

      await page.mouse.move(to.x, to.y);
      await page.mouse.up();
      await expect(problem(page)).toHaveText('Diese IBAN stimmt nicht. Prüf sie bitte noch mal.');
      await expect(bankForm(page).getByLabel('Antworten')).toBeEmpty();

      const phone = page.getByRole('textbox', { name: 'Telefon' });
      await phone.fill('12');
      await phone.blur();
      await expect(phone).toHaveAttribute('aria-invalid', 'true');
    });
  }

  test('neither the click before nor a key ends a press', async ({ page }) => {
    // Paused, or what the click before left to run has run before the press.
    await page.clock.install({ time: new Date('2026-12-11T09:00:00Z') });
    await page.clock.pauseAt(new Date('2026-12-11T09:00:01Z'));
    await save(page).scrollIntoViewIfNeeded();
    const field = await pointAt(account(page));
    const button = await pointAt(save(page));
    await page.mouse.click(field.x, field.y);
    await page.keyboard.insertText(WRONG_IBAN);
    await page.mouse.move(button.x, button.y);
    await page.mouse.down();
    await expect(account(page)).not.toBeFocused();
    await page.clock.runFor(1);
    await page.keyboard.press('Shift');
    await page.keyboard.press('ContextMenu');
    await expect(problem(page)).toHaveCount(0);

    await page.mouse.up();
    await expect(bankForm(page).getByLabel('Antworten')).toHaveText('Abgelehnt');
    await expect(problem(page)).toBeVisible();
  });

  test('a value corrected before the press ends stays right', async ({ page }) => {
    await account(page).fill(WRONG_IBAN);
    await save(page).scrollIntoViewIfNeeded();
    const { x, y } = await pointAt(save(page));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect(account(page)).not.toBeFocused();
    await account(page).fill(RIGHT_IBAN);
    await page.mouse.move(x, 1);
    await page.mouse.up();
    await expect(account(page)).toBeFocused();
    await expect(account(page)).not.toHaveAttribute('aria-invalid', 'true');
    await expect(problem(page)).toHaveCount(0);
  });
});

const dateForm = (page: Page): Locator => page.getByRole('region', { name: 'Termin', exact: true });
const formDate = (page: Page): Locator => dateForm(page).getByRole('group', { name: 'Termin am' });
const savedDates = (page: Page): Locator => page.getByLabel('Gespeicherte Termine');
/** Replaces the form's draft from another control while the date field keeps the focus. */
async function openRepair(page: Page): Promise<void> {
  await dateForm(page).getByRole('button', { name: 'Reparatur öffnen' }).dispatchEvent('click');
  await expect(page.getByLabel('Offener Termin')).toHaveText('Reparatur');
  await expect(formDate(page)).toBeFocused();
}

test('Enter in a date submits its form, and not during a save', async ({ page }) => {
  await formDate(page).focus();
  await page.keyboard.type('15112027');
  await page.keyboard.press('Enter');
  await expect(savedDates(page)).toHaveText('Wartung 2027-11-15');

  await expect(dateForm(page).getByRole('button', { name: 'Speichern', exact: true })).toBeDisabled();
  await page.keyboard.press('Enter');
  await dateForm(page).getByRole('button', { name: 'Speichern beantworten' }).click();
  await formDate(page).focus();
  await page.keyboard.press('Enter');
  await expect(savedDates(page)).toHaveText('Wartung 2027-11-15, Wartung 2027-11-15');
});

test('a year of two digits is completed by Enter, and only the next Enter submits it', async ({ page }) => {
  await page.clock.install();
  await formDate(page).focus();
  await page.keyboard.type('151126');
  // A pause completes nothing: the person may still type the rest.
  await page.clock.runFor(5000);
  await expect(formDate(page)).toContainText('15.11.26––');
  await page.keyboard.down('Enter');
  await expect(formDate(page)).toContainText('15.11.2026');
  // A key held down repeats, which is no second press.
  await page.keyboard.down('Enter');
  await expect(savedDates(page)).toBeEmpty();
  await page.keyboard.up('Enter');
  await page.keyboard.press('Enter');
  await expect(savedDates(page)).toHaveText('Wartung 2026-11-15');
});

for (const [way, leave] of [
  ['Tab', (page: Page) => page.keyboard.press('Tab')],
  ['Shift+Tab', (page: Page) => page.keyboard.press('Shift+Tab')],
  ['the left arrow', (page: Page) => page.keyboard.press('ArrowLeft')],
  ['the right arrow', (page: Page) => page.keyboard.press('ArrowRight')],
  ['the up arrow', (page: Page) => page.keyboard.press('ArrowUp')],
  ['the calendar', (page: Page) => formDate(page).getByRole('button', { name: 'Kalender öffnen' }).click()],
  ['another segment', (page: Page) => formDate(page).locator('[data-segment="day"]').click()],
  ['another field', (page: Page) => page.getByRole('textbox', { name: 'Telefon' }).click()],
] as const) {
  test(`a year of two digits is completed when the person moves on with ${way}`, async ({ page }) => {
    await formDate(page).locator('[data-segment="year"]').click();
    await page.keyboard.type('28');
    await leave(page);
    await expect(formDate(page)).toContainText('10.12.2028');
  });
}

test('a day picked in the calendar replaces a year still being typed', async ({ page }) => {
  // The calendar opens on today's month or on the typed one: here both are December 2027.
  await page.clock.setFixedTime(new Date('2027-12-10T10:00:00+01:00'));
  await formDate(page).locator('[data-segment="year"]').click();
  await page.keyboard.type('27');
  await formDate(page).getByRole('button', { name: 'Kalender öffnen' }).click();
  await page.getByRole('button', { name: 'Zum nächsten Monat' }).click();
  await page
    .getByRole('grid')
    .getByRole('button', { name: /17\. Januar/ })
    .click();
  await expect(formDate(page)).toContainText('17.01.2028');
  await page.getByRole('textbox', { name: 'Telefon' }).click();
  await expect(formDate(page)).toContainText('17.01.2028');
});

test('Enter in a date picks none of several submit buttons', async ({ page }) => {
  const rule = page.getByRole('region', { name: 'Regel', exact: true });
  await rule.getByRole('group', { name: 'Gültig ab' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Gewählte Regel')).toBeEmpty();
  await rule.getByRole('button', { name: 'Ausnahme anlegen' }).click();
  await expect(page.getByLabel('Gewählte Regel')).toHaveText('Gesendet');
});

test('a form refuses a year before 1900, says so and saves the corrected one', async ({ page }) => {
  const year = formDate(page).locator('[data-segment="year"]');
  const message = page
    .getByRole('region', { name: 'Termin', exact: true })
    .getByText('Bitte wähle ein gültiges Datum.');
  await year.click();
  await page.keyboard.type('202');
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(message).toBeVisible();
  await expect(formDate(page)).toContainText('10.12.0202');
  await expect(formDate(page)).toBeFocused();
  await expect(savedDates(page)).toBeEmpty();
  await year.click();
  await page.keyboard.type('2027');
  await expect(message).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(savedDates(page)).toHaveText('Wartung 2027-12-10');
});

for (const [variant, title] of [
  ['card', 'Angaben'],
  ['compact', 'Fakten'],
] as const) {
  test(`${variant} details refuse a year before 1900 at the date and save a year of two digits`, async ({
    page,
  }) => {
    const details = page.getByRole('region', { name: title, exact: true });
    const year = details.locator('[data-segment="year"]');
    const save = details.getByRole('button', { name: 'Speichern' });
    await details.getByRole('button', { name: /Eintritt/ }).click();
    await year.click();
    await page.keyboard.type('202');
    await page.keyboard.press('Enter');
    await save.click();
    await expect(details.getByText('Bitte wähle ein gültiges Datum.')).toBeVisible();
    await expect(details.getByRole('group', { name: 'Datum', exact: true })).toBeFocused();
    await year.click();
    await page.keyboard.type('2026');
    // Nothing has changed, so the button waits. The press leaves the field, which completes the year and enables it.
    await expect(save).toBeDisabled();
    await year.click();
    await page.keyboard.type('28');
    await save.click({ force: true });
    await expect(details.getByText('2028-12-10')).toBeVisible();
  });
}

test('a date with a time shows the year it stores', async ({ page }) => {
  const start = page.getByRole('group', { name: 'Beginn', exact: true });
  const stored = page.getByLabel('Gespeicherter Beginn');
  const year = start.locator('[data-segment="year"]');
  await year.click();
  await page.keyboard.type('27');
  await page.keyboard.press('Enter');
  await expect(stored).toHaveText('2027-12-10T12:34');
  await expect(start).toContainText('10.12.2027');
  await year.click();
  await page.keyboard.type('0026');
  await expect(stored).toHaveText('0026-12-10T12:34');
  await expect(start).toContainText('10.12.0026');
});

test('a date its owner reads differently keeps the digits typed', async ({ page }) => {
  await page.getByRole('group', { name: 'Verschobener Tag' }).focus();
  await page.keyboard.type('15072027');
  await expect(page.getByLabel('Gespeicherter Tag')).toHaveText('2027-07-15');
});

test('the calendar opens on the month of the date the field holds, not on the current one', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2027-03-08T11:00:00Z'));
  await formDate(page).getByRole('button', { name: 'Kalender öffnen' }).click();
  await expect(page.getByRole('grid', { name: 'Dezember 2026' })).toBeVisible();
});

test('Enter in the calendar picks its day and submits nothing', async ({ page }) => {
  await formDate(page).focus();
  await formDate(page).getByRole('button', { name: 'Kalender öffnen' }).click();
  await page
    .getByRole('grid')
    .getByRole('button', { name: /17\. Dezember/ })
    .press('Enter');
  await expect(page.getByRole('grid')).toHaveCount(0);
  await expect(formDate(page)).toContainText('17.12.2026');
  await expect(savedDates(page)).toBeEmpty();
});

test('a draft replaced while the date has the focus is the one the next key changes', async ({ page }) => {
  await formDate(page).focus();
  await page.keyboard.press('ArrowUp');
  await expect(formDate(page)).toContainText('11.12.2026');
  await openRepair(page);
  await page.keyboard.press('ArrowUp');
  await expect(formDate(page)).toContainText('21.05.2027');
});

test('a year being typed outlives a replaced draft and changes nothing else in it', async ({ page }) => {
  // Paused, or a slow run outlasts the second after which the field completes the year by itself.
  await page.clock.install({ time: new Date('2026-12-11T09:00:00Z') });
  await page.clock.pauseAt(new Date('2026-12-11T09:00:01Z'));
  await formDate(page).locator('[data-segment="year"]').click();
  await page.keyboard.type('28');
  await openRepair(page);
  await expect(formDate(page)).toContainText('20.05.28––');
  await page.keyboard.press('Tab');
  await expect(formDate(page)).toContainText('20.05.2028');
  await expect(page.getByLabel('Offener Termin')).toHaveText('Reparatur');
});

const filterDate = (page: Page): Locator => page.getByRole('group', { name: 'Datum von' });
const nextValue = (page: Page): Locator => page.getByRole('button', { name: 'Nächsten Stand zeigen' });
/** Shows the values the filter still owes, oldest first, while the date keeps the focus. */
async function showLateValues(page: Page, days: string[]): Promise<void> {
  for (const day of days) {
    await nextValue(page).dispatchEvent('click');
    await expect(filterDate(page)).toContainText(day);
  }
}

test('a filter value that arrives late leaves the newer digits alone', async ({ page }) => {
  await filterDate(page).focus();
  await page.keyboard.type('15');
  await showLateValues(page, ['01.12.2026']);
  await page.keyboard.type('07');
  await page.keyboard.press('Enter');
  await showLateValues(page, ['15.12.2026', '15.07.2026']);
  await expect(nextValue(page)).toBeDisabled();
  await expect(savedDates(page)).toBeEmpty();
});

test('a day corrected before its late values arrive stays corrected', async ({ page }) => {
  await filterDate(page).focus();
  await page.keyboard.type('15');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('17');
  await showLateValues(page, ['01.12.2026', '15.12.2026']);
  await page.keyboard.type('07');
  await showLateValues(page, ['01.12.2026', '17.12.2026', '17.07.2026']);
});

test('a late value from before the field was left does not replace digits typed after it', async ({
  page,
}) => {
  await filterDate(page).focus();
  await page.keyboard.type('15');
  await filterDate(page).blur();
  await filterDate(page).focus();
  await page.keyboard.type('20');
  await showLateValues(page, ['01.12.2026']);
  await page.keyboard.type('09');
  await showLateValues(page, ['15.12.2026', '02.12.2026', '20.12.2026', '20.09.2026']);
});

test('late values that arrive after the field was left are what the next key changes', async ({ page }) => {
  await filterDate(page).focus();
  await page.keyboard.type('15');
  await filterDate(page).blur();
  await filterDate(page).focus();
  await showLateValues(page, ['01.12.2026', '15.12.2026']);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type('07');
  await showLateValues(page, ['15.07.2026']);
});

test('a late value from before a calendar pick leaves the picked day alone', async ({ page }) => {
  await filterDate(page).focus();
  await page.keyboard.type('15');
  await page.keyboard.press('ArrowLeft');
  await filterDate(page).getByRole('button', { name: 'Kalender öffnen' }).click();
  await page
    .getByRole('grid')
    .getByRole('button', { name: /17\. Dezember/ })
    .click();
  await showLateValues(page, ['01.12.2026']);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type('07');
  await showLateValues(page, ['15.12.2026', '17.12.2026', '17.07.2026']);
});

test('a limited field counts the characters left once a fifth or less remain', async ({ page }) => {
  const main = page.getByRole('main');
  const note = main.getByRole('textbox', { name: 'Notiz' });
  await note.fill('a'.repeat(31));
  await expect(main.getByText(/Zeichen$/)).toHaveCount(0);
  await note.fill('a'.repeat(32));
  await expect(main.getByText('Noch 8 Zeichen')).toBeVisible();
  await expect(note).toHaveAccessibleDescription('Noch 8 Zeichen');
  await note.fill('a'.repeat(39));
  await expect(main.getByText('Noch 1 Zeichen')).toBeVisible();
  await note.fill('a'.repeat(40));
  await expect(note).toHaveAccessibleDescription('Zeichenlimit erreicht');
});

test.describe('form parts', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 900 });
    await openContractFixture(page, 'focus', { stylesheet: true });
  });
  const parts = (page: Page) => page.getByRole('region', { name: 'Formularteile' });
  const box = (target: Locator) =>
    target.evaluate((element) => {
      const { top, height } = element.getBoundingClientRect();
      return { top, height };
    });

  test('on a phone the search and the filter button share one height and one line', async ({ page }) => {
    const search = await box(parts(page).getByRole('textbox', { name: 'Aufträge durchsuchen' }));
    const filter = await box(parts(page).getByRole('button', { name: 'Filter' }));
    expect(search).toEqual(filter);
  });

  test('a section that opens is a finger high on a phone and keeps its text below the field above', async ({
    page,
  }) => {
    const trigger = parts(page).getByRole('button', { name: 'Weitere Angaben' });
    const button = await box(trigger);
    const section = await box(trigger.locator('..'));
    expect(button.height).toBeGreaterThanOrEqual(44);
    // The reach above the text lies in the gap; without it the text would move down by as much.
    expect(section.top - button.top).toBe(12);
  });

  for (const { width, height, gap } of [
    { width: 375, height: 44, gap: 12 },
    { width: 1280, height: 20, gap: 0 },
  ]) {
    test(`closed sections below each other at ${width} px keep apart and never make their dialog scroll`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const body = parts(page).getByTestId('sections');
      const [first, second] = await Promise.all(
        ['Technische Angaben', 'Gewährleistung'].map((name) => box(body.getByRole('button', { name }))),
      );
      expect(first?.height).toBe(height);
      // The distance between the two texts beyond their own 20 px line.
      expect((second?.top ?? 0) - (first?.top ?? 0) - 20).toBe(gap);
      expect(await body.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
    });
  }

  test('a focused field stays blue under the mouse', async ({ page }) => {
    const fields = [
      parts(page).getByRole('textbox', { name: 'Geschätzte Dauer' }).locator('..'),
      parts(page).getByRole('textbox', { name: 'Ein langer Name' }),
      parts(page).getByRole('group', { name: 'Geplante Uhrzeit' }),
    ];
    for (const field of fields) {
      await field.click();
      const focused = await field.evaluate((element) => {
        const { borderColor, boxShadow } = getComputedStyle(element);
        return boxShadow === `${borderColor} 0px 0px 0px 1px inset`;
      });
      expect(await field.evaluate((element) => element.matches(':hover'))).toBe(true);
      expect(focused).toBe(true);
    }
  });

  test('a label that wraps starts each line at the left', async ({ page }) => {
    const label = parts(page).getByText('Ein langer Name, der in zwei Zeilen umbricht');
    const lines = await label.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return [...range.getClientRects()].map((line) => line.left);
    });
    expect(lines.length).toBeGreaterThan(1);
    expect(new Set(lines).size).toBe(1);
  });

  test('a changed effort shows the way back to the automatic value', async ({ page }) => {
    const effort = parts(page).getByRole('textbox', { name: 'Geplanter Arbeitsaufwand' });
    const back = parts(page).getByRole('button', { name: 'Wieder automatisch berechnen' });
    await expect(effort).toHaveValue('4');
    await expect(back).toHaveCount(0);
    await effort.fill('7');
    expect((await box(back)).height).toBeGreaterThanOrEqual(44);
    await back.click();
    await expect(effort).toHaveValue('4');
    await expect(back).toHaveCount(0);

    await effort.fill('7');
    await back.press('Enter');
    await expect(effort).toHaveValue('4');
    await expect(effort).toBeFocused();
  });
});
