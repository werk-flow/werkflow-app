import { expect, type Locator, type Page } from '@playwright/test';
import { inPageTab } from '../../golden/support/steps/shared';
import { dismissDialog, settled } from '../../golden/support/steps/interaction';
import { narrowOnlyTab, NARROW_ONLY_HIDDEN_FROM } from './narrow-only-tab';

// On phones the area tabs are in a popover and own requests are at the end of the task list.
export function phoneTaskView(route: string, width: number, value: string) {
  if (route !== '/aufgaben' || width >= 1280 || value === 'tasks' || value === 'notes') return null;
  return value === 'own' ? 'own' : 'area';
}

export async function expectPhoneTaskView(page: Page, value: string) {
  if (value === 'own') {
    await expect(inPageTab(page.getByRole('main'), 'tasks')).toHaveAttribute('data-state', 'active');
    await expect(
      page.getByRole('region', { name: /^(Meine Anträge|Keine Urlaubsanträge von dir)$/ }),
    ).toBeVisible();
  } else await expect(page.getByRole('button', { name: 'Bereich: ' + value })).toBeVisible();
}

/** Prepare the switch before the recorder starts. Return the gesture that it should measure. */
export async function prepareGeometryTab(page: Page, route: string, value: string, width: number) {
  const main = page.getByRole('main');
  if (width >= NARROW_ONLY_HIDDEN_FROM && (await narrowOnlyTab(main, value).count()) > 0) return;
  const phone = phoneTaskView(route, width, value);
  const scope = phone === 'area' ? page.getByRole('dialog', { name: 'Bereich' }) : main;
  if (phone === 'area') await main.getByRole('button', { name: /^Bereich:/ }).click();
  const key = phone === 'own' ? 'tasks' : value;
  const target = inPageTab(scope, key);
  await leaveSelectedGeometryTab(page, scope, key);
  return async () => {
    await target.click();
    if (phone === 'area') {
      await expect(target).toHaveAttribute('data-state', 'active');
      await dismissDialog(scope);
    }
  };
}

/** A recorded tab press must leave another visible tab, including when the target is the default. */
async function leaveSelectedGeometryTab(page: Page, main: Locator, value: string) {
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
