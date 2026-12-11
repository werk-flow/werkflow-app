import { expect, type Page, type TestInfo } from '@playwright/test';
import rawBaseline from '../../../lib/ui/primary-actions-baseline.json';

import { z } from '../../../lib/zod';
import { nextFrames } from './layout-measure';
import type { CaptureSpec } from './acceptance-rounds';

const baseline = z.record(z.string(), z.number().int().min(2)).parse(rawBaseline);

/** The same view keeps its ceiling when a later acceptance set captures it. */
export function primaryView(capture: CaptureSpec): string {
  const detail =
    capture.view.kind === 'tab'
      ? capture.view.value
      : capture.view.kind === 'dialog'
        ? capture.view.opener
        : '';
  return `${capture.route}:${capture.view.kind}:${detail}:${capture.state ?? 'ready'}`;
}

/** Counts rendered primary actions separately in the main view and each portal. */
export async function expectPrimaryActions(
  page: Page,
  identity: string,
  testInfo: TestInfo,
  options: { soft?: boolean } = {},
): Promise<void> {
  await nextFrames(page);
  const regions = await page.evaluate(() => {
    const sample = document.createElement('span');
    sample.hidden = true;
    sample.style.backgroundColor = 'var(--primary)';
    document.body.append(sample);
    const primaryStyle = getComputedStyle(sample);
    const hasPrimaryToken = primaryStyle.getPropertyValue('--primary').trim().length > 0;
    const primaryColor = primaryStyle.backgroundColor;
    sample.remove();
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
          // Selected input, toggle and tab colors do not promote an action.
          if (element.hasAttribute('aria-pressed')) return false;
          if (['checkbox', 'radio', 'switch', 'tab', 'combobox'].includes(element.getAttribute('role') ?? ''))
            return false;
          if (element.closest(layers) !== (root.matches(layers) ? root : null)) return false;
          // Count registry actions and controls painted with the same theme token.
          return (
            Array.from(element.classList).some((token) => /^!?bg-primary!?$/.test(token)) ||
            (hasPrimaryToken && style.backgroundColor === primaryColor)
          );
        })
        .map((element) =>
          (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().replace(/\s+/g, ' '),
        );
      return { region: root === main ? 'main' : `dialog-${index}`, actions };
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
      accepted ?? 1,
    );
  }
}
