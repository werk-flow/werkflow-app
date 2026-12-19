import { test } from '../support/fixtures';
import { settleAcceptanceEntries, writeCapture } from '../support/acceptance-captures';
import { COMPANY_SCREENS } from '../support/company/screens';
import { inEachCompanyView } from '../support/company/views';
import { expectNoDrift } from '../support/drift/check';

// Every screen of the app with the data of one made-up SHK company on an ordinary
// working day (tests/audit/support/company/), one test per screen and role. Each
// proves that the screen shows its data and not its empty state, holds it to Grundlagen
// and its pattern (lib/testing/drift/), then writes its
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
      const capture = {
        id: screen.id,
        role: screen.role,
        view: screen.dialog ? 'dialog' : 'page',
        primaryView: null,
      } as const;
      await inEachCompanyView(
        { rolePage, browser, baseURL, world },
        screen,
        async ({ page, scope, width, scheme }) => {
          await expectNoDrift(page, testInfo, screen.id, { width, scheme });
          await screen.check?.(page, { width, scheme });
          if (screen.reveal)
            await scope
              .getByText(screen.reveal, { exact: true })
              .filter({ visible: true })
              .scrollIntoViewIfNeeded();
          await writeCapture(
            page,
            testInfo,
            SET,
            capture,
            screen.route,
            width,
            scheme,
            screen.dialog ? scope : null,
            false,
          );
        },
      );
    });
});
