import { expect, type Page, type TestInfo } from '@playwright/test';
import rawBaseline from '../../../lib/ui/primary-actions-baseline.json';

import { filledPrimaryActions } from '../../../lib/testing/primary-actions';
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
  options: { soft?: boolean; mainIdentity?: string; limits?: Partial<Record<string, number>> } = {},
): Promise<void> {
  await nextFrames(page);
  const regions = await page.evaluate(filledPrimaryActions, null);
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
    const accepted = (options.limits ?? baseline)[key];
    const check = options.soft ? expect.soft : expect;
    check(actions.length, `${key}: ${actions.join(', ')}; keep one filled primary`).toBeLessThanOrEqual(
      accepted ?? 1,
    );
  }
}
