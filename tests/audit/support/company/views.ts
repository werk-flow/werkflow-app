import type { Browser, Locator, Page } from '@playwright/test';
import { kiOrganizationFor } from '../../../golden/support/db/ki';
import type { SessionRole } from '../../../golden/support/sessions';
import { settled } from '../../../golden/support/steps/interaction';
import { createSupportPage } from '../../../golden/support/support-session';
import type { TestUser, TestWorld } from '../../../golden/support/world';
import { expectReady } from '../acceptance-captures';
import { DESKTOP, VIEWPORT_HEIGHT } from '../open-layer-plan';
import { stateCapturePlan } from '../acceptance-state-plan';
import { withState } from '../acceptance-states';
import type { SurfaceContext } from '../surface-fixtures';
import { testBusinessDate } from '../../../../lib/testing/runner/business-date';
import { asScreenAccount, expectData, openCompanyScreen, type CompanyScreen } from './screens';
import { switchScheme } from '../../../../lib/testing/scheme';

/** One look at an open company screen: the page and its open layer or main scope at one width in one scheme. */
export type CompanyView = {
  page: Page;
  scope: Locator;
  width: number;
  scheme: 'light' | 'dark';
  /**
   * Proves again what never settles on purpose, after a resize: a held state (`CompanyScreen.state`), or a
   * page ready but for its running answer (`CompanyScreen.running`).
   */
  held?: () => Promise<void>;
};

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
  const { role } = screen;
  if (role === 'support') {
    const { page } = await createSupportPage({ browser, baseUrl: baseURL });
    await inEachOpenView(page, world, screen, look, widths);
    await page.context().close();
    return;
  }
  if (screen.session === 'payroll') return inEachOpenView(await rolePage(role), world, screen, look, widths);
  const { organizationId, users } = await kiOrganizationFor(world);
  await asScreenAccount(world, screen, users[role], async (user) => {
    const page = await rolePage(role, { user, organizationId });
    const { state } = screen;
    if (!state) return inEachOpenView(page, world, screen, look, widths);
    await inEachStateView(
      { page, role, world, businessDate: testBusinessDate(), route: screen.route },
      screen,
      state,
      look,
      widths,
    );
  });
}

async function inEachOpenView(
  page: Page,
  world: TestWorld,
  screen: CompanyScreen,
  look: (view: CompanyView) => Promise<void>,
  widths: readonly number[],
): Promise<void> {
  let scope: Locator | undefined;
  for (const width of widths) {
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT[width] ?? DESKTOP.height });
    // Open a layer from its trigger at each width. A page keeps its state when the viewport narrows.
    if (!scope || screen.dialog) scope = await openCompanyScreen(page, world, screen, width);
    for (const scheme of ['light', 'dark'] as const) {
      await switchScheme(page, scheme);
      const opened = scope;
      const running = screen.running
        ? opened.locator('[aria-busy="true"]').filter({ hasText: screen.running })
        : undefined;
      const ready = () =>
        screen.role === 'support'
          ? settled(page)
          : expectReady(page, opened, screen.dialog ? 'dialog' : 'page', running, screen.failed);
      await ready();
      await look({ page, scope: opened, width, scheme, ...(running ? { held: ready } : {}) });
    }
  }
}

/**
 * Holds the page in its state at each width and hands each view to `look` while exactly that state is on
 * screen (acceptance-states.ts): light, then dark. The company is seeded before, so the shell around the
 * held page shows the company's own counts, and the held page shows what it draws without a read.
 */
async function inEachStateView(
  context: SurfaceContext,
  screen: CompanyScreen,
  state: NonNullable<CompanyScreen['state']>,
  look: (view: CompanyView) => Promise<void>,
  widths: readonly number[],
): Promise<void> {
  for (const width of widths)
    await withState(
      context,
      { kind: 'page' },
      stateCapturePlan(state, 'page'),
      width,
      async (prove, scope) => {
        await expectData(scope, screen);
        for (const scheme of ['light', 'dark'] as const) {
          await switchScheme(context.page, scheme);
          await prove();
          await look({ page: context.page, scope, width, scheme, held: prove });
        }
      },
    );
}
