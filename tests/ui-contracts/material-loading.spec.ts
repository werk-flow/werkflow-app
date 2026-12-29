import { expect, test, type Locator } from '@playwright/test';
import { openContractFixture } from './open-fixture';

async function firstRowOffset(material: Locator) {
  return material.evaluate((section) => {
    const row = section.querySelector('[data-testid="job-material-line"], [data-slot="list-row"]');
    if (!row) throw new Error('Missing first material row');
    return row.getBoundingClientRect().top - section.getBoundingClientRect().top;
  });
}

test('office material reserves the command height above four paired rows without a count or commands', async ({
  page,
  context,
}) => {
  await page.addInitScript(() => {
    window.uiContractJobRecord = 'loading';
  });
  await openContractFixture(page, 'edit-job', { stylesheet: true });
  const material = page.getByRole('region', { name: 'Material', exact: true });
  await expect(material.getByRole('heading', { name: 'Material', exact: true })).toBeVisible();
  await expect(material).toHaveText('Material');
  await expect(material.getByRole('button')).toHaveCount(0);
  const ready = await context.newPage();
  await openContractFixture(ready, 'material-use', { stylesheet: true });
  const loaded = ready.getByRole('region', { name: 'Material', exact: true });
  await expect(loaded.getByTestId('job-material-line')).toBeVisible();
  for (const width of [320, 375, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await ready.setViewportSize({ width, height: 900 });
    const shift = (await firstRowOffset(loaded)) - (await firstRowOffset(material));
    expect.soft(Math.abs(shift), `first material row at ${width}px`).toBeLessThanOrEqual(8);
    const rows = await material.evaluate((section) =>
      Array.from(section.querySelectorAll('[data-slot="list-row"]'), (row) => {
        const bars = Array.from(row.querySelectorAll('[data-slot="skeleton"]'), (bar) =>
          bar.getBoundingClientRect(),
        );
        const [title, detail] = bars;
        return {
          height: row.getBoundingClientRect().height,
          gap: title && detail && detail.top - title.bottom,
          bars: bars.map((bar) => [bar.height, Math.round((100 * bar.width) / row.clientWidth)]),
        };
      }),
    );
    expect(rows, `material at ${width}px`).toEqual(
      [
        [64, 40],
        [48, 52],
        [72, 34],
        [56, 46],
      ].map(([title, detail]) => ({
        height: 52,
        gap: 6,
        bars: [
          [14, title],
          [12, detail],
        ],
      })),
    );
  }
});
