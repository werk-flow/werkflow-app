import { expect, type Locator } from '@playwright/test';

// A touch click can have detail 1 even on the second tap. Replay event times so the
// interval is independent of the time the preview takes to render on the runner.
async function release(button: Locator, at: number) {
  await button.evaluate((element, timeStamp) => {
    const event = new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' });
    Object.defineProperty(event, 'timeStamp', { value: timeStamp });
    element.dispatchEvent(event);
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  }, at);
}

export async function expectSeparatePriceConfirmation(button: Locator, held = false) {
  const page = button.page();
  const down = () => button.dispatchEvent('pointerdown', { pointerType: 'touch' });
  const sent = () =>
    page.evaluate(() => window.uiContractWholesalerImport.confirmations.map((c) => c.priceFingerprint));
  await page.evaluate(() => {
    const contract = window.uiContractWholesalerImport;
    contract.confirmHeld = true;
    contract.confirmError = 'prices_changed';
  });
  await expect(button).toBeEnabled();
  await down();
  await release(button, 1000);
  await expect(button).toBeDisabled();
  await expect.poll(sent).toHaveLength(1);
  const first = await sent();
  if (held) await down();
  await page.evaluate(() => window.uiContractWholesalerImport.releaseConfirm?.());
  await expect(button).toBeEnabled();
  await expect.poll(() => page.evaluate(() => window.uiContractWholesalerImport.priceMoves)).toBe(1);
  if (!held) await down();
  await release(button, held ? 1800 : 1185);
  expect(await sent()).toEqual(first);
  await down();
  await release(button, 2500);
  await expect.poll(sent).toHaveLength(2);
  expect((await sent())[1]).not.toBe(first[0]);
}
