import type { Locator, Page } from '@playwright/test';

export const photoInput = (page: Page): Locator => page.getByRole('main').getByTestId('customer-photo-input');

/** Chooses a drawn picture of `width` by half of it, as the phone's own dialog hands it over. */
export async function choosePhoto(page: Page, width: number): Promise<void> {
  const address = await page.evaluate((wide) => {
    const canvas = document.createElement('canvas');
    canvas.width = wide;
    canvas.height = wide / 2;
    canvas.getContext('2d')?.fillRect(0, 0, wide / 2, wide / 2);
    return canvas.toDataURL('image/png');
  }, width);
  await photoInput(page).setInputFiles({
    name: 'foto.png',
    mimeType: 'image/png',
    buffer: Buffer.from(address.split(',')[1] ?? '', 'base64'),
  });
}
