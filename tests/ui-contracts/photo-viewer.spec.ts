import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

type Finger = { x: number; y: number; id: number };

/** Real touches through Chromium's input pipeline, so the viewer sees the pointer events a phone sends. */
async function touch(cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', fingers: Finger[]) {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : fingers });
}

async function openViewer(page: Page) {
  await page.getByRole('button', { name: 'Foto 1 öffnen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Foto 1' });
  await expect(dialog.getByRole('img', { name: 'Foto 1' })).toBeVisible();
  const frame = dialog.locator('[data-slot="zoomable-image"]');
  const box = await frame.boundingBox();
  if (!box) throw new Error('The viewer has no frame.');
  return { dialog, frame, center: { x: box.x + box.width / 2, y: box.y + box.height / 2 } };
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await openContractFixture(page, 'photo-viewer', { stylesheet: true });
});

test('a double tap zooms in, and another shows the whole photo again', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  const { frame, center } = await openViewer(page);
  const finger = { ...center, id: 1 };
  for (let tap = 0; tap < 2; tap += 1) {
    await touch(cdp, 'touchStart', [finger]);
    await touch(cdp, 'touchEnd', []);
  }
  await expect(frame).toHaveAttribute('data-zoomed', 'true');
  for (let tap = 0; tap < 2; tap += 1) {
    await touch(cdp, 'touchStart', [finger]);
    await touch(cdp, 'touchEnd', []);
  }
  await expect(frame).not.toHaveAttribute('data-zoomed');
});

test('two fingers moving apart zoom in', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  const { frame, center } = await openViewer(page);
  await touch(cdp, 'touchStart', [
    { x: center.x - 20, y: center.y, id: 1 },
    { x: center.x + 20, y: center.y, id: 2 },
  ]);
  for (const spread of [40, 60, 80]) {
    await touch(cdp, 'touchMove', [
      { x: center.x - spread, y: center.y, id: 1 },
      { x: center.x + spread, y: center.y, id: 2 },
    ]);
  }
  await touch(cdp, 'touchEnd', []);
  await expect(frame).toHaveAttribute('data-zoomed', 'true');
});

test('a swipe down closes the viewer; a short drag does not', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  const { dialog, center } = await openViewer(page);
  await touch(cdp, 'touchStart', [{ ...center, id: 1 }]);
  await touch(cdp, 'touchMove', [{ x: center.x, y: center.y + 60, id: 1 }]);
  await touch(cdp, 'touchEnd', []);
  await expect(dialog).toBeVisible();

  await touch(cdp, 'touchStart', [{ ...center, id: 1 }]);
  for (const down of [60, 120, 180])
    await touch(cdp, 'touchMove', [{ x: center.x, y: center.y + down, id: 1 }]);
  await touch(cdp, 'touchEnd', []);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Foto 1 öffnen' })).toBeFocused();
});

test('a double click zooms with a mouse', async ({ page }) => {
  const { frame } = await openViewer(page);
  await frame.dblclick();
  await expect(frame).toHaveAttribute('data-zoomed', 'true');
  await frame.dblclick();
  await expect(frame).not.toHaveAttribute('data-zoomed');
});
