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
import { companyFor, companyMemberAccount, openCompanyScreen, type CompanyScreen } from './screens';
import { switchScheme } from '../../../../lib/testing/scheme';

/** One look at an open company screen: the page and its open layer or main scope at one width in one scheme. */
export type CompanyView = {
  page: Page;
  scope: Locator;
  width: number;
  scheme: 'light' | 'dark';
  /** Proves a held state again, for a screen that shows one (`CompanyScreen.state`). */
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
  const { organizationId, users } = await kiOrganizationFor(world);
  const { role } = screen;
  const page =
    role === 'support'
      ? (await createSupportPage({ browser, baseUrl: baseURL })).page
      : await rolePage(role, {
          user: screen.member ? await companyMemberAccount(world, screen.member) : users[role],
          organizationId,
        });
  if (screen.state && role !== 'support') {
    await inEachStateView(
      { page, role, world, businessDate: testBusinessDate(), route: screen.route },
      screen.state,
      look,
      widths,
    );
    return;
  }
  let scope: Locator | undefined;
  for (const width of widths) {
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT[width] ?? DESKTOP.height });
    // Open a layer from its trigger at each width. A page keeps its state when the viewport narrows.
    if (!scope || screen.dialog) scope = await openCompanyScreen(page, world, screen, width);
    for (const scheme of ['light', 'dark'] as const) {
      await switchScheme(page, scheme);
      const busy = scope.locator('[aria-busy="true"]');
      const running = screen.running
        ? screen.running.reduce<Locator>(
            (rows, words) => rows.or(busy.filter({ hasText: words })),
            busy.filter({ hasText: screen.running[0] }),
          )
        : undefined;
      await (role === 'support'
        ? settled(page)
        : expectReady(page, scope, screen.dialog ? 'dialog' : 'page', running));
      await look({ page, scope, width, scheme });
    }
  }
  if (role === 'support') await page.context().close();
}

/**
 * Holds the page in its state at each width and hands each view to `look` while exactly that state is on
 * screen (acceptance-states.ts): light, then dark. The company is seeded first, so the shell around the
 * held page shows the company's own counts.
 */
async function inEachStateView(
  context: SurfaceContext,
  state: NonNullable<CompanyScreen['state']>,
  look: (view: CompanyView) => Promise<void>,
  widths: readonly number[],
): Promise<void> {
  await companyFor(context.world);
  for (const width of widths)
    await withState(
      context,
      { kind: 'page' },
      stateCapturePlan(state, 'page'),
      width,
      async (prove, scope) => {
        for (const scheme of ['light', 'dark'] as const) {
          await switchScheme(context.page, scheme);
          await prove();
          await look({ page: context.page, scope, width, scheme, held: prove });
        }
      },
    );
}
