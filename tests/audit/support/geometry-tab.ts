import { expect, type Page } from '@playwright/test';
import { inPageTab } from '../../golden/support/steps/shared';
import { settled } from '../../golden/support/steps/interaction';
import { narrowOnlyTab, NARROW_ONLY_HIDDEN_FROM } from './narrow-only-tab';

/** A recorded tab press must leave another visible tab, including when the target is the default. */
export async function leaveSelectedGeometryTab(page: Page, value: string, width: number): Promise<void> {
  const main = page.getByRole('main');
  if (width >= NARROW_ONLY_HIDDEN_FROM && (await narrowOnlyTab(main, value).count()) > 0) return;
  const target = inPageTab(main, value);
  await expect(target).toBeVisible();
  if ((await target.getAttribute('data-state')) !== 'active') return;
  const list = main.getByRole('tablist').filter({ has: inPageTab(page, value) });
  for (const candidate of await list.getByRole('tab').all()) {
    if (
      (await candidate.getAttribute('data-value')) === value ||
      !(await candidate.isVisible()) ||
      !(await candidate.isEnabled())
    )
      continue;
    await candidate.click();
    await expect(target).toHaveAttribute('data-state', 'inactive');
    await settled(page);
    return;
  }
  throw new Error(`The active tab ${value} has no other enabled visible tab to leave.`);
}
