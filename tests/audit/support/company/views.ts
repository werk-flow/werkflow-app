import type { Browser, Locator, Page } from '@playwright/test';
import { kiOrganizationFor } from '../../../golden/support/db/ki';
import type { SessionRole } from '../../../golden/support/sessions';
import { settled } from '../../../golden/support/steps/interaction';
import { createSupportPage } from '../../../golden/support/support-session';
import type { TestUser, TestWorld } from '../../../golden/support/world';
import { expectReady } from '../acceptance-captures';
import { DESKTOP, VIEWPORT_HEIGHT } from '../open-layer-plan';
import { openCompanyScreen, type CompanyScreen } from './screens';
import { switchScheme } from '../../../../lib/testing/scheme';

/** One look at an open company screen: the page and its open layer or main scope at one width in one scheme. */
export type CompanyView = { page: Page; scope: Locator; width: number; scheme: 'light' | 'dark' };

type Opener = {
  rolePage: (role: SessionRole, account?: { user: TestUser; organizationId: string }) => Promise<Page>;
  browser: Browser;
  baseURL: string | undefined;
  world: TestWorld;
};

/**
 * Opens a company screen as its role and hands each view to `look` once it is ready: at each width, widest
 * first, light, then dark.
 */
export async function inEachCompanyView(
  { rolePage, browser, baseURL, world }: Opener,
  screen: CompanyScreen,
  look: (view: CompanyView) => Promise<void>,
  widths: readonly number[] = [1280, 375],
): Promise<void> {
  const { organizationId, users } = await kiOrganizationFor(world);
  const { role } = screen;
  const page =
    role === 'support'
      ? (await createSupportPage({ browser, baseUrl: baseURL })).page
      : await rolePage(role, { user: users[role], organizationId });
  let scope: Locator | undefined;
  for (const width of widths) {
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT[width] ?? DESKTOP.height });
    // Open a layer from its trigger at each width. A page keeps its state when the viewport narrows.
    if (!scope || screen.dialog) scope = await openCompanyScreen(page, world, screen, width);
    for (const scheme of ['light', 'dark'] as const) {
      await switchScheme(page, scheme);
      await (role === 'support'
        ? settled(page)
        : expectReady(page, scope, screen.dialog ? 'dialog' : 'page'));
      await look({ page, scope, width, scheme });
    }
  }
  if (role === 'support') await page.context().close();
}
