import { expect, test, type Locator } from '@playwright/test';
import { nextStepPanel, openContractFixture } from './open-fixture';

test('a count reveals invalid drafts and focuses its first rendered field, regardless of edit order', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openContractFixture(page, 'inventory-stock-count', { stylesheet: true });
  const first = page.getByRole('textbox', {
    name: 'Kupferrohr 15 mm WWWWWWWWWWWWWWWWWWWWWWW: gezählte Menge',
    exact: true,
  });
  const second = page.getByRole('textbox', { name: 'Rohrschelle 15 mm: gezählte Menge', exact: true });
  const search = page.getByRole('textbox', { name: 'Artikel in der Zählung suchen', exact: true });
  const review = page.getByRole('button', { name: 'Differenzen prüfen', exact: true });

  await second.fill('falsch');
  await first.fill('falsch');
  await search.fill('S-3');
  await expect(first).toHaveCount(0);
  await expect(second).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Siphon: gezählte Menge', exact: true })).toBeVisible();
  await review.click();

  await expect(search).toHaveValue('');
  await expect(first).toHaveAttribute('aria-invalid', 'true');
  await expect(second).toHaveAttribute('aria-invalid', 'true');
  await expect(first).toBeFocused();
  await expect(first).toHaveValue('falsch');
  await expect(second).toHaveValue('falsch');

  // A second submit, with the rows already visible, returns focus to the same first failure.
  await review.click();
  await expect(first).toBeFocused();
});

test('a refused quantity stays typed through a new stock level, and the one submit stands below the page on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openContractFixture(page, 'inventory-stock-count', { stylesheet: true });
  const quantity = page.getByRole('textbox', { name: 'Siphon: gezählte Menge', exact: true });
  const review = page.getByRole('button', { name: 'Differenzen prüfen', exact: true });
  const main = page.getByRole('main');
  const body = main.locator('[data-page-body]');
  const unsaved = main.getByText('Prüfe zuerst die markierten Mengen. Sie sind noch nicht gespeichert.');

  // A count is entered standing in the store: every field takes a thumb.
  await expect(quantity).toBeVisible();
  await expect(main.getByText('0 von 3 Artikeln gezählt', { exact: true })).toBeInViewport();
  for (const field of await body.getByRole('textbox').all())
    expect((await field.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await expect(review).toHaveCount(1);
  await expect(body.getByRole('button', { name: 'Differenzen prüfen', exact: true })).toHaveCount(0);

  // Enter in the field submits as the button does; the refused save keeps the quantity.
  await quantity.fill('7,5');
  await quantity.press('Enter');
  await expect(unsaved.filter({ visible: true })).toHaveCount(1);
  await expect(quantity).toBeFocused();
  await expect(quantity).toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('button', { name: 'Neuen Stand laden', exact: true }).click();
  await expect(main.getByText('S-3 · Bestand 11 Stück · nicht gezählt', { exact: true })).toBeVisible();
  await expect(quantity).toHaveValue('7,5');
  await expect(quantity).toHaveAttribute('aria-invalid', 'true');

  // From the tablet on the step's panel holds the same single submit and its answer.
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(review).toHaveCount(1);
  await expect(body.getByRole('button', { name: 'Differenzen prüfen', exact: true })).toHaveCount(1);
  await expect(unsaved.filter({ visible: true })).toHaveCount(1);
  await expect(quantity).toHaveValue('7,5');
});

// A real review can finish between two releases. Replay their times independently of the test runner.
for (const [pointerType, clicks] of [
  ['touch', 1],
  ['mouse', 2],
  ['mouse', 1],
] as const) {
  test(`a double ${pointerType} press on review cannot also book the count (click detail ${clicks})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 900 });
    await openContractFixture(page, 'inventory-stock-count', { stylesheet: true });
    const review = page.getByRole('button', { name: 'Differenzen prüfen', exact: true });
    const book = page.getByRole('button', { name: 'Zählung buchen', exact: true });
    const bookings = () => page.evaluate(() => window.uiContractCountBookings ?? []);
    const press = (button: Locator, at: number, detail = 1) =>
      button.evaluate(
        (node, input) => {
          const up = new PointerEvent('pointerup', { bubbles: true, pointerType: input.pointerType });
          Object.defineProperty(up, 'timeStamp', { value: input.at });
          node.dispatchEvent(up);
          node.dispatchEvent(
            new MouseEvent('click', { bubbles: true, cancelable: true, detail: input.detail }),
          );
        },
        { pointerType, at, detail },
      );
    await page.evaluate(() => {
      window.uiContractCountBookings = [];
    });
    await press(review, 1000);
    await expect.poll(() => page.evaluate(() => !!window.uiContractFinishCountReview)).toBe(true);
    await page.evaluate(() => window.uiContractFinishCountReview?.());
    await page.getByRole('button', { name: 'Neuen Stand laden', exact: true }).click();
    await expect(book).toBeEnabled();
    await press(book, 1185, clicks);
    expect(await bookings()).toEqual([]);
    await press(book, 2000);
    await expect.poll(bookings).toEqual([1]);
  });
}

test('a changed item that now matches stays visible without counting as a difference', async ({ page }) => {
  await openContractFixture(page, 'inventory-stock-count', { stylesheet: true });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Zählung mit Differenz laden').click();
  await button('Differenzen prüfen').press('Enter');
  await button('Neuen Stand laden').click();
  const section = page.getByRole('region', { name: 'Differenzen', exact: true });
  await expect(section.getByText('1', { exact: true })).toBeVisible();
  await button('Zählung buchen').press('Enter');
  await button('Neuen Stand laden').click();
  await expect(
    nextStepPanel(page).getByText('0 Differenzen · 1 stimmen · 0 nicht gezählt', { exact: true }),
  ).toBeVisible();
  await expect(section.getByText('Siphon', { exact: true })).toBeVisible();
  await expect(section.getByText('0', { exact: true })).toBeVisible();
});
