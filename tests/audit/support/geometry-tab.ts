import { expect, type Locator, type Page } from '@playwright/test';
import { inPageTab } from '../../golden/support/steps/shared';
import { settled } from '../../golden/support/steps/interaction';

// On phones the area tabs are in a popover and own requests are at the end of the task list.
export function phoneTaskView(route: string, width: number, value: string) {
  if (route !== '/aufgaben' || width >= 1280 || value === 'tasks' || value === 'notes') return null;
  return value === 'own' ? 'own' : 'area';
}

export async function expectPhoneTaskView(page: Page, value: string): Promise<void> {
  if (value === 'own') {
    await expect(inPageTab(page.getByRole('main'), 'tasks')).toHaveAttribute('data-state', 'active');
    await expect(
      page.getByRole('region', { name: /^(Meine Anträge|Keine Urlaubsanträge von dir)$/ }),
    ).toBeVisible();
  } else await expect(page.getByRole('button', { name: 'Bereich: ' + value })).toBeVisible();
}

/** Leave the target before recording so even a default tab has a real switch to measure. */
export async function prepareGeometryTab(
  page: Page,
  route: string,
  value: string,
  width: number,
): Promise<Locator> {
  const main = page.getByRole('main');
  const phone = phoneTaskView(route, width, value);
  const scope = phone === 'area' ? page.getByRole('dialog', { name: 'Bereich' }) : main;
  if (phone === 'area') await main.getByRole('button', { name: /^Bereich:/ }).click();
  const key = phone === 'own' ? 'tasks' : value;
  const target = inPageTab(scope, key);
  await expect(target).toBeVisible();
  if ((await target.getAttribute('data-state')) !== 'active') return target;
  const list = scope.getByRole('tablist').filter({ has: inPageTab(page, key) });
  for (const candidate of await list.getByRole('tab').all()) {
    if (
      (await candidate.getAttribute('data-value')) === key ||
      !(await candidate.isVisible()) ||
      !(await candidate.isEnabled())
    )
      continue;
    await candidate.click();
    await expect(target).toHaveAttribute('data-state', 'inactive');
    await settled(page);
    return target;
  }
  throw new Error(`The active tab ${value} has no other enabled visible tab to leave.`);
}
