import { expect, type Page, type TestInfo } from '@playwright/test';
import rawBaseline from '../../../lib/ui/primary-actions-baseline.json';

import { z } from '../../../lib/zod';
import { nextFrames } from './layout-measure';
import type { DialogOpener } from './dialog-opener';
import type { CaptureSpec } from './acceptance-rounds';

const baseline = z.record(z.string(), z.number().int().min(2)).parse(rawBaseline);

/** The same view keeps its ceiling when a later acceptance set captures it. */
export function primaryView(
  capture: CaptureSpec,
  region: 'view' | 'main' = 'view',
  mainView?: DialogOpener['mainView'],
): string {
  if (region === 'main' && capture.view.kind === 'dialog')
    return `${mainView?.route ?? capture.route}:${mainView?.tab ? 'tab' : 'page'}:${mainView?.tab ?? ''}:${capture.view.overFailedPage ? 'error' : 'ready'}`;
  const detail =
    capture.view.kind === 'tab'
      ? capture.view.value
      : capture.view.kind === 'dialog'
        ? capture.view.opener
        : '';
  // A page holding only its client reads shows its server-rendered actions, so the ready view's ceiling holds.
  const state = capture.view.kind === 'page' && capture.view.clientLoading ? 'ready' : capture.state;
  return `${capture.route}:${capture.view.kind}:${detail}:${state ?? 'ready'}`;
}

/** Counts rendered primary actions separately in the main view and each portal. */
export async function expectPrimaryActions(
  page: Page,
  identity: string,
  testInfo: TestInfo,
  options: { soft?: boolean; mainIdentity?: string } = {},
): Promise<void> {
  await nextFrames(page);
  const regions = await page.evaluate(() => {
    // Captures disable animations too: inspect the settled background paint.
    for (const animation of document.getAnimations())
      if (animation instanceof CSSTransition && animation.transitionProperty === 'background-color')
        animation.finish();
    const primaryColors = ['--primary', '--primary-hover', '--primary-active'].flatMap((token) =>
      [100, 90, 80].flatMap((opacity) => {
        const sample = document.createElement('span');
        sample.hidden = true;
        sample.style.backgroundColor =
          opacity === 100 ? `var(${token})` : `color-mix(in oklab, var(${token}) ${opacity}%, transparent)`;
        document.body.append(sample);
        const style = getComputedStyle(sample);
        const colors = style.getPropertyValue(token).trim() ? [style.backgroundColor] : [];
        sample.remove();
        return colors;
      }),
    );
    const layers = '[role="dialog"], [role="alertdialog"]';
    const main = document.querySelector('main') ?? document.body;
    const roots = [main, ...Array.from(document.querySelectorAll(layers))];
    return roots.map((root, index) => {
      const actions = Array.from(root.querySelectorAll<HTMLElement>('button, a[href], [role="button"]'))
        .filter((element) => {
          const box = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          if (box.width === 0 || box.height === 0 || style.visibility === 'hidden') return false;
          for (let ancestor: HTMLElement | null = element; ancestor; ancestor = ancestor.parentElement) {
            if (getComputedStyle(ancestor).opacity === '0') return false;
          }
          if (element.closest('[data-clock-fab]')) return false;
          // Selected input, toggle and tab colors do not promote an action.
          if (element.hasAttribute('aria-pressed')) return false;
          if (['checkbox', 'radio', 'switch', 'tab', 'combobox'].includes(element.getAttribute('role') ?? ''))
            return false;
          if (element.closest(layers) !== (root.matches(layers) ? root : null)) return false;
          return primaryColors.includes(style.backgroundColor);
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
    const regionIdentity =
      region === 'main'
        ? (options.mainIdentity ?? identity.replace(/:dialog:[^:]+:[^:]+:/, ':page::ready:'))
        : identity;
    const key = `${regionIdentity}:${region}`;
    const accepted = baseline[key];
    const check = options.soft ? expect.soft : expect;
    check(actions.length, `${key}: ${actions.join(', ')}; keep one filled primary`).toBeLessThanOrEqual(
      accepted ?? 1,
    );
  }
}
