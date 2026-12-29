import { test, expect } from '@playwright/test';
import { getTimeAccountFailureMessage } from '@/lib/time-accounts/messages';
import {
  periodPreparationButton,
  periodPreparationDialog,
  PERIOD_COPY,
} from '../golden/support/steps/time-area';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

for (const width of [320, 375, 768, 1280, 1920]) {
  test(`periods open by month and keep the preparation button in place at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const action = page.getByRole('main').locator('[data-pattern-region="primary"]:visible');
    await openContractFixture(page, 'period-list-loading', {
      stylesheet: true,
      extraCss: 'main{height:700px}',
    });
    const before = await action.boundingBox();
    const placeholders = page.getByRole('main').locator('[data-slot="list-row"]:visible');
    const loadingRows =
      width < 768
        ? await placeholders.evaluateAll((rows) =>
            rows.map((row) => ({
              classes: row.getAttribute('class'),
              hidden: row.getAttribute('aria-hidden'),
              linked: row.hasAttribute('href'),
            })),
          )
        : [];
    await page.evaluate(() => window.dispatchEvent(new Event('ui-contract:route-refresh')));
    const target = periodPreparationButton(page);
    await expect(target).toBeEnabled();
    const after = await action.boundingBox();
    if (!before || !after) throw new Error('Missing preparation action');
    for (const key of ['x', 'y', 'width', 'height'] as const)
      expect(Math.abs(after[key] - before[key]), key).toBeLessThanOrEqual(8);
    expect((await target.boundingBox())?.height).toBe(width < 768 ? 52 : 36);
    const link = page.getByRole('link', { name: 'November 2026', exact: true });
    await expect(link).toHaveAttribute('href', '/zeiterfassung/perioden/11');
    const box = await link.boundingBox();
    if (!box) throw new Error('Missing period link');
    expect(after.y > box.y).toBe(width < 768);
    if (width < 768) {
      expect(after.y + after.height).toBeGreaterThanOrEqual(700);
      expect(loadingRows).toEqual(
        Array(5).fill({ classes: await link.getAttribute('class'), hidden: 'true', linked: false }),
      );
    }
    await link.focus();
    await expect(link).toBeFocused();
    if (width >= 768) {
      const cell = page.getByRole('row').filter({ has: link }).getByRole('cell', { name: '8', exact: true });
      expect(
        await cell.evaluate((node) => {
          const rect = node.getBoundingClientRect();
          return document
            .elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
            ?.closest('a')
            ?.getAttribute('href');
        }),
      ).toBe('/zeiterfassung/perioden/11');
    }
  });
}
test('a refused preparation keeps its month, then opens the saved month on success', async ({ page }) => {
  await openContractFixture(page, 'period-list', { stylesheet: true, extraCss: 'main{height:700px}' });
  await periodPreparationButton(page).click();
  const dialog = periodPreparationDialog(page);
  const field = dialog.getByRole('textbox', { name: PERIOD_COPY.month, exact: true });
  const submit = dialog.getByRole('button', { name: PERIOD_COPY.preparePeriod, exact: true });
  await expect(field).toHaveValue('11.2026');
  await field.fill('');
  await field.blur();
  await submit.click();
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await field.fill('2026-09');
  await field.blur();
  await submit.click();
  await expectHeldWrite(page, 'prepare-period');
  expect(await page.evaluate(() => window.uiContractWrites.calls[0]?.input)).toEqual({ month: '2026-09' });
  await expect(dialog.getByRole('button', { name: 'Periode wird vorbereitet', exact: true })).toHaveAttribute(
    'aria-busy',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await answerHeldWrite(page, 'prepare_failed');
  await expect(dialog).toContainText(getTimeAccountFailureMessage('prepare', 'prepare_failed'));
  await expect(field).toHaveValue('09.2026');
  await submit.click();
  await expectHeldWrite(page, 'prepare-period', 'prepare-period');
  await answerHeldWrite(page, null);
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/zeiterfassung\/perioden\/prepared$/);
});

test('an approver outside the office can open a listed month without being offered preparation', async ({
  page,
}) => {
  await openContractFixture(page, 'period-list-approver', {
    stylesheet: true,
    extraCss: 'main{height:700px}',
  });
  await expect(page.getByRole('link', { name: 'November 2026', exact: true })).toBeVisible();
  await expect(periodPreparationButton(page)).toHaveCount(0);
});
