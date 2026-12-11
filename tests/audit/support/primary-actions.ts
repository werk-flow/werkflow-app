import { expect, type Page, type TestInfo } from '@playwright/test';
import rawBaseline from '../../../lib/ui/primary-actions-baseline.json';

import { z } from '../../../lib/zod';

const baseline = z.record(z.string(), z.array(z.string()).min(2)).parse(rawBaseline);

/** Counts rendered primary actions separately in the main view and each portal. */
export async function expectPrimaryActions(
  page: Page,
  identity: string,
  testInfo: TestInfo,
  options: { soft?: boolean } = {},
): Promise<void> {
  const regions = await page.evaluate(() => {
    const layers = '[role="dialog"], [role="alertdialog"]';
    const main = document.querySelector('main') ?? document.body;
    const roots = [main, ...Array.from(document.querySelectorAll(layers))];
    return roots.map((root, index) => {
      const actions = Array.from(root.querySelectorAll<HTMLElement>('button, a[href], [role="button"]'))
        .filter((element) => {
          const box = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          if (box.width === 0 || box.height === 0 || style.visibility === 'hidden') return false;
          if (element.closest('[data-clock-fab]')) return false;
          if (element.closest(layers) !== (root.matches(layers) ? root : null)) return false;
          // Count asChild links as well as buttons:
          // legacy hand-built controls must obey the same limit as Button.
          return Array.from(element.classList).some((token) => /^!?bg-primary!?$/.test(token));
        })
        .map((element) =>
          (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().replace(/\s+/g, ' '),
        );
      const occurrences = new Map<string, number>();
      const keys = actions.map((label) => {
        const ordinal = (occurrences.get(label) ?? 0) + 1;
        occurrences.set(label, ordinal);
        return `${label}#${ordinal}`;
      });
      return { region: root === main ? 'main' : `dialog-${index}`, actions: keys };
    });
  });
  await testInfo.attach('primary-actions.json', {
    body: JSON.stringify({ identity, regions }),
    contentType: 'application/json',
  });
  for (const { region, actions } of regions) {
    const key = `${identity}:${region}`;
    const accepted = baseline[key];
    const check = options.soft ? expect.soft : expect;
    check(actions.length, `${key}: ${actions.join(', ')}; keep one filled primary`).toBeLessThanOrEqual(
      accepted?.length ?? 1,
    );
    if (accepted !== undefined)
      check([...actions].sort(), `${key}: remove resolved actions from the baseline`).toEqual(
        [...accepted].sort(),
      );
  }
}
