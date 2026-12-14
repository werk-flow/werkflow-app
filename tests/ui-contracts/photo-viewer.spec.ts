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

test('a pinch keeps the detail between the fingers in place', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  const { dialog, frame, center } = await openViewer(page);
  const image = dialog.getByRole('img', { name: 'Foto 1' });
  const before = await image.boundingBox();
  if (!before) throw new Error('The photo has no box.');
  const detailX = 60;
  const share = (detailX - before.x) / before.width;
  await touch(cdp, 'touchStart', [
    { x: detailX - 20, y: center.y, id: 1 },
    { x: detailX + 20, y: center.y, id: 2 },
  ]);
  for (const spread of [25, 30, 35, 40])
    await touch(cdp, 'touchMove', [
      { x: detailX - spread, y: center.y, id: 1 },
      { x: detailX + spread, y: center.y, id: 2 },
    ]);
  await touch(cdp, 'touchEnd', []);
  await expect(frame).toHaveAttribute('data-zoomed', 'true');
  await expect
    .poll(async () => {
      const box = await image.boundingBox();
      return box ? Math.round(box.x + box.width * share - detailX) : null;
    })
    .toBe(0);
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

test('a zoomed panorama dragged far down stays in view', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  const { dialog, frame, center } = await openViewer(page);
  const finger = { ...center, id: 1 };
  for (let tap = 0; tap < 2; tap += 1) {
    await touch(cdp, 'touchStart', [finger]);
    await touch(cdp, 'touchEnd', []);
  }
  await expect(frame).toHaveAttribute('data-zoomed', 'true');
  const top = center.y - 300;
  await touch(cdp, 'touchStart', [{ x: center.x, y: top, id: 1 }]);
  for (const down of [180, 360, 540]) await touch(cdp, 'touchMove', [{ x: center.x, y: top + down, id: 1 }]);
  await touch(cdp, 'touchEnd', []);
  // The strip is shorter than the screen even zoomed, so it has no room to slide up or down.
  await expect
    .poll(async () => {
      const box = await dialog.getByRole('img', { name: 'Foto 1' }).boundingBox();
      return box ? Math.round(box.y + box.height / 2 - center.y) : null;
    })
    .toBe(0);
});

test('a swipe that turns into a pinch does not close the viewer', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  const { dialog, center } = await openViewer(page);
  await touch(cdp, 'touchStart', [{ ...center, id: 1 }]);
  for (const down of [60, 120, 180])
    await touch(cdp, 'touchMove', [{ x: center.x, y: center.y + down, id: 1 }]);
  const low = center.y + 180;
  await touch(cdp, 'touchStart', [
    { x: center.x, y: low, id: 1 },
    { x: center.x + 120, y: low, id: 2 },
  ]);
  await touch(cdp, 'touchMove', [
    { x: center.x, y: low, id: 1 },
    { x: center.x + 60, y: low, id: 2 },
  ]);
  // The second finger lifts, then the first, without moving again.
  await touch(cdp, 'touchMove', [{ x: center.x, y: low, id: 1 }]);
  await touch(cdp, 'touchEnd', []);
  await expect(dialog.getByRole('img', { name: 'Foto 1' })).toHaveCSS('opacity', '1');
  await expect(dialog).toBeVisible();
});

test('a photo smaller than the screen is fitted to it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { dialog, frame } = await openViewer(page);
  const image = dialog.getByRole('img', { name: 'Foto 1' });
  await expect(image).toHaveCSS('object-fit', 'contain');
  const [frameBox, imageBox] = await Promise.all([frame.boundingBox(), image.boundingBox()]);
  // The 400 px panorama is drawn across the whole 1280 px frame, not at its own width.
  expect(imageBox?.width).toBe(frameBox?.width);
  expect(imageBox?.height).toBe(frameBox?.height);
});

test('a double click zooms with a mouse', async ({ page }) => {
  const { frame } = await openViewer(page);
  await frame.dblclick();
  await expect(frame).toHaveAttribute('data-zoomed', 'true');
  await frame.dblclick();
  await expect(frame).not.toHaveAttribute('data-zoomed');
});
