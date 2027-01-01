import type { TestInfo } from '@playwright/test';
import { LAYOUTS, layoutWidths } from '../../../../lib/testing/drift/layouts';
import { CONVERTED_SCREENS } from '../../../../lib/testing/drift/screen-table';
import { COMPANY_SCREENS, type CompanyScreen } from '../company/screens';
import { inEachCompanyView } from '../company/views';
import { expectNoDrift } from './check';

/**
 * The converted company screens (lib/testing/drift/screen-table.ts) of one part. The admin has more
 * screens than all other roles together, so they run as the group `audit:visual:drift:admin` and the
 * others as `audit:visual:drift:team`, beside each other in CI.
 */
export const convertedScreens = (part: 'admin' | 'team'): CompanyScreen[] =>
  COMPANY_SCREENS.filter(
    ({ id, role }) => CONVERTED_SCREENS.includes(id) && (role === 'admin') === (part === 'admin'),
  );

/** Holds a converted screen to Grundlagen and its pattern, at each width of its layout, light and dark. */
export async function expectConvertedScreen(
  opener: Parameters<typeof inEachCompanyView>[0],
  screen: CompanyScreen,
  testInfo: TestInfo,
): Promise<void> {
  const layout = LAYOUTS[screen.id];
  await inEachCompanyView(
    opener,
    screen,
    async ({ page, width, scheme }) => {
      await expectNoDrift(page, testInfo, screen.id, { width, scheme });
      await screen.check?.(page, { width, scheme });
    },
    layout ? layoutWidths(layout) : undefined,
  );
}
