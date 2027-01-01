import { expect, test, type Locator, type Page } from '@playwright/test';
import { interactionTargets } from '../../lib/testing/interaction-audit/browser';
import { openContractFixture } from './open-fixture';

const VIEWS = ['Tag', 'Woche', 'Monat'] as const;

async function openCalendar(page: Page, view: (typeof VIEWS)[number]) {
  await page.clock.setFixedTime(new Date('2026-09-08T10:00:00Z'));
  await page.addInitScript(() => {
    location.hash = 'employee:full';
  });
  await openContractFixture(page, 'calendar-return', { stylesheet: true, heading: 'Kalender' });
  const tab = page.getByRole('tab', { name: view, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  const pane = page.getByRole('region', { name: 'Kalenderansicht', exact: true });
  await expect(pane.getByRole('button', { name: 'Wartung 8. früh' })).toBeVisible();
  return pane;
}

/** Each pair of controls that cover the same place, where a tap would reach the wrong one. */
function overlaps(pane: Locator): Promise<string[]> {
  return pane.getByRole('button').evaluateAll((controls) => {
    const boxes = controls.map((control) => ({
      name: control.getAttribute('aria-label') ?? control.textContent,
      box: control.getBoundingClientRect(),
    }));
    return boxes.flatMap(({ name, box }, index) =>
      boxes
        .slice(index + 1)
        .filter(
          ({ box: other }) =>
            Math.min(box.right, other.right) - Math.max(box.left, other.left) > 0.5 &&
            Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top) > 0.5,
        )
        .map((other) => `${name} / ${other.name}`),
    );
  });
}

test.describe('a phone held sideways', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });

  for (const view of VIEWS) {
    test(`gives an employee's ${view} 44 px targets that never cover each other`, async ({ page }) => {
      const pane = await openCalendar(page, view);
      const cdp = await page.context().newCDPSession(page);
      for (const standard of [16, 18]) {
        await cdp.send('Page.setFontSizes', { fontSizes: { standard } });
        const targets = await interactionTargets(page.getByRole('main'));
        expect(
          targets.filter(({ hidden, small }) => !hidden && small).map(({ name }) => name),
          `targets below 44 px at a ${standard} px font`,
        ).toEqual([]);
        expect(await overlaps(pane), `overlaps at a ${standard} px font`).toEqual([]);
      }
    });
  }
});
