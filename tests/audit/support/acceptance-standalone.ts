import { interactionRoot } from '../../../lib/testing/interaction-audit/measure';
import { expect, type Browser, type Locator, type Page, type TestInfo } from '@playwright/test';
import { standaloneScreen } from '../../../lib/testing/selection/standalone-route-inventory';
import { busyBesides } from '../../golden/support/busy-besides';
import { settled } from '../../golden/support/steps/interaction';
import type { TestWorld } from '../../golden/support/world';
import { showAppFonts } from './app-fonts';
import { writeCapture } from './acceptance-captures';
import type { StandaloneCaptureSpec } from './acceptance-rounds';
import { FAILED_REGION_SELECTOR, SKELETON_SELECTOR, standaloneTarget } from './acceptance-state-plan';
import { withStandaloneLoading } from './acceptance-states';
import { VIEWPORT_HEIGHT } from './open-layer-plan';
import { openStandaloneScreen } from './standalone-sessions';
import { switchScheme } from '../../../lib/testing/scheme';

/** A standalone capture that may leave one element running, such as the spinner of a check without an answer yet. */
export type StandaloneCapture = StandaloneCaptureSpec & {
  /** The one busy element `visit` leaves on purpose: it stays busy, and nothing else may. */
  running?: (page: Page) => Locator;
};

/**
 * Captures a screen outside the app shell at each width and scheme. The screen
 * opens with the session its inventory entry names, and the session helper
 * refuses a redirect, so the image shows the requested screen. Its own module:
 * only the groups that capture such a screen import the standalone sessions.
 */
export async function captureStandalone(
  input: { browser: Browser; baseURL: string | undefined; world: TestWorld; testInfo: TestInfo },
  set: string,
  capture: StandaloneCapture,
): Promise<void> {
  const screen = standaloneScreen(capture.screen);
  const { context, page, path } = await openStandaloneScreen({ ...input, screen });
  try {
    const identity = {
      id: capture.id,
      role: screen.session,
      view: 'standalone',
      primaryView: `${capture.screen}:${capture.visit ? capture.id : (capture.query ?? '')}:${capture.loadingFrom ? 'loading' : 'ready'}`,
    } as const;
    // A capture may open the screen at another address of the same route, such as other filters.
    const target = standaloneTarget(path, capture.query);
    const { address } = target;
    const shown = (selector: string) => () => expect(page.locator(selector).first()).toBeVisible();
    const captureSchemes = async (width: number, ready: () => Promise<void>): Promise<void> => {
      for (const scheme of capture.schemes) {
        await switchScheme(page, scheme);
        await ready();
        if (capture.state !== 'error')
          await expect(page.locator('[data-slot="section-error"]:visible')).toHaveCount(0);
        await showAppFonts(page);
        await writeCapture(
          page,
          input.testInfo,
          set,
          identity,
          address,
          width,
          scheme,
          interactionRoot(page),
          scheme === capture.schemes.at(-1),
        );
      }
    };
    for (const width of capture.widths) {
      await page.setViewportSize({ width, height: VIEWPORT_HEIGHT[width] ?? 800 });
      if (capture.loadingFrom !== undefined) {
        await withStandaloneLoading(page, { from: capture.loadingFrom, to: target }, () =>
          captureSchemes(width, shown(SKELETON_SELECTOR)),
        );
        continue;
      }
      if (address !== path) await page.goto(address);
      await capture.visit?.(page, input.world);
      const running = capture.running?.(page);
      if (capture.state === undefined)
        await captureSchemes(width, () =>
          running
            ? expect
                .poll(() => busyBesides(page, running), { message: 'only the declared element is busy' })
                .toEqual([])
            : settled(page),
        );
      else
        await captureSchemes(
          width,
          shown(capture.state === 'loading' ? SKELETON_SELECTOR : FAILED_REGION_SELECTOR),
        );
    }
  } finally {
    await context.close();
  }
}
