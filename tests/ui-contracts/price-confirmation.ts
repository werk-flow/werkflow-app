import { expect, type Locator } from '@playwright/test';

const touch = { pointerType: 'touch', pointerId: 2 };
const mouse = { pointerType: 'mouse', pointerId: 1 };

// Even a second touch can have detail 1. Replay event times independently of render speed.
async function release(button: Locator, at: number, pointer = touch) {
  await button.evaluate(
    (element, { timeStamp, pointer }) => {
      const event = new PointerEvent('pointerup', { bubbles: true, ...pointer });
      Object.defineProperty(event, 'timeStamp', { value: timeStamp });
      element.dispatchEvent(event);
      element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    },
    { timeStamp: at, pointer },
  );
}

export async function expectSeparatePriceConfirmation(
  button: Locator,
  gesture: 'double tap' | 'held press' | 'overlapping press' = 'double tap',
) {
  const page = button.page();
  const down = () => button.dispatchEvent('pointerdown', touch);
  const sent = () =>
    page.evaluate(() => window.uiContractWholesalerImport.confirmations.map((c) => c.priceFingerprint));
  await page.evaluate(() => {
    const contract = window.uiContractWholesalerImport;
    contract.confirmHeld = true;
    contract.confirmError = 'prices_changed';
  });
  await expect(button).toBeEnabled();
  await down();
  // Leave the finger down while a mouse confirms the old preview.
  if (gesture === 'overlapping press') await button.click();
  else await release(button, 1000);
  await expect(button).toBeDisabled();
  await expect.poll(sent).toHaveLength(1);
  const first = await sent();
  if (gesture === 'held press') await down();
  await page.evaluate(() => window.uiContractWholesalerImport.releaseConfirm?.());
  await expect(button).toBeEnabled();
  await expect.poll(() => page.evaluate(() => window.uiContractWholesalerImport.priceMoves)).toBe(1);
  if (gesture === 'double tap') await down();
  if (gesture === 'overlapping press') await button.dispatchEvent('pointerdown', mouse);
  await release(button, gesture === 'double tap' ? 1185 : 1800);
  expect(await sent()).toEqual(first);
  // A stale release must leave the deliberate press on the refreshed preview intact.
  if (gesture !== 'overlapping press') await down();
  await release(button, 2500, gesture === 'overlapping press' ? mouse : touch);
  await expect.poll(sent).toHaveLength(2);
  expect((await sent())[1]).not.toBe(first[0]);
}
