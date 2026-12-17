import { test } from '../support/fixtures';
import { expectReady, settleAcceptanceEntries, writeCapture } from '../support/acceptance-captures';
import { kiOrganizationFor } from '../../golden/support/db/ki';
import { settled } from '../../golden/support/steps/interaction';
import { createSupportPage } from '../../golden/support/support-session';
import { DESKTOP, VIEWPORT_HEIGHT } from '../support/open-layer-plan';
import { COMPANY_SCREENS, openCompanyScreen } from '../support/company/screens';

// Every screen of the app with the data of one made-up SHK company on an ordinary
// working day (tests/audit/support/company/), one test per screen and role. Each
// proves that the screen shows its data and not its empty state, then writes its
// image: `bun run test:audit:focused --grep "@ACCEPT shk-betrieb <screen>"`. The
// rounds and the sets press every control; this spec presses none, because a full
// calendar has hundreds. Tags: @AUDIT-VISUAL-ACCEPT, @ACCEPT shk-betrieb.

const SET = 'shk-betrieb';

test.afterEach(async ({}, testInfo) => {
  settleAcceptanceEntries(testInfo);
});

test.describe(`@AUDIT-VISUAL-ACCEPT @ACCEPT ${SET}`, () => {
  for (const screen of COMPANY_SCREENS)
    test(`@ACCEPT ${SET} ${screen.id}`, async ({ rolePage, browser, baseURL, world }, testInfo) => {
      const { organizationId, users } = await kiOrganizationFor(world);
      const { role } = screen;
      const page =
        role === 'support'
          ? (await createSupportPage({ browser, baseUrl: baseURL })).page
          : await rolePage(role, { user: users[role], organizationId });
      const scope = await openCompanyScreen(page, world, screen);
      const capture = { id: screen.id, role, view: 'page', primaryView: null } as const;
      for (const width of [1280, 375]) {
        await page.setViewportSize({ width, height: VIEWPORT_HEIGHT[width] ?? DESKTOP.height });
        for (const scheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme: scheme });
          await (role === 'support' ? settled(page) : expectReady(page, scope, 'page'));
          if (screen.reveal)
            await scope
              .getByText(screen.reveal, { exact: true })
              .filter({ visible: true })
              .scrollIntoViewIfNeeded();
          await writeCapture(page, testInfo, SET, capture, screen.route, width, scheme, null, false);
        }
      }
      if (role === 'support') await page.context().close();
    });
});
