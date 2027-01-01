import { expect, test } from '../support/fixtures';
import { settleAcceptanceEntries, writeCapture } from '../support/acceptance-captures';
import { companyExamples } from '../support/company/examples';
import { COMPANY_SCREENS } from '../support/company/screens';
import { inEachCompanyView } from '../support/company/views';
import { expectNoDrift, recordDrift } from '../support/drift/check';
import { currentRunKey, readRunManifest } from '../../golden/support/run-state';
import { comparedWidths } from '../../../lib/testing/drift/compare-run';
import { comparedScreen } from '../../../lib/testing/runner/screen-comparison-run';

// Every screen of the app with the data of one made-up SHK company on an ordinary
// working day (tests/audit/support/company/), one test per screen and role. Each
// proves that the screen shows its data and not its empty state, or the loading view it
// names, holds it to Grundlagen and its pattern (lib/testing/drift/), then writes its
// image: `bun run test:audit:focused --grep "@ACCEPT shk-betrieb <screen>"`. The
// rounds and the sets press every control; this spec presses none, because a full
// calendar has hundreds. Tags: @AUDIT-VISUAL-ACCEPT, @ACCEPT shk-betrieb.

const SET = 'shk-betrieb';

// The images stand beside the signed-off mockup renders: at 2x, and on the phone at the page's whole height.
// A role page's own context takes the scale from here, as from every other context option.
test.use({ deviceScaleFactor: 2 });

test.afterEach(async ({}, testInfo) => {
  settleAcceptanceEntries(testInfo);
});

test.describe(`@AUDIT-VISUAL-ACCEPT @ACCEPT ${SET}`, () => {
  for (const { screen, screenId } of companyExamples(COMPANY_SCREENS))
    test(`@ACCEPT ${SET} ${screen.id}`, async ({ rolePage, browser, baseURL, world }, testInfo) => {
      const capture = {
        id: screen.id,
        role: screen.role,
        view: screen.dialog ? 'dialog' : 'page',
        primaryView: null,
      } as const;
      const compared = comparedScreen(readRunManifest(currentRunKey())) === screenId;
      const checkDrift = compared ? recordDrift : expectNoDrift;
      await inEachCompanyView(
        { rolePage, browser, baseURL, world },
        screen,
        async ({ page, scope, width, scheme, held }) => {
          // The view before scrolled to its revealed line, where a pinned header covers the rows to measure.
          if (screen.reveal)
            await scope.evaluate((root) => {
              for (const element of [root, ...root.querySelectorAll('*')]) element.scrollTop = 0;
            });
          await checkDrift(page, testInfo, screenId, { width, scheme }, capture);
          await screen.check?.(page, { width, scheme });
          if (screen.reveal)
            await scope
              .getByText(screen.reveal, { exact: true })
              .filter({ visible: true })
              .scrollIntoViewIfNeeded();
          expect(await page.evaluate(() => devicePixelRatio), 'the capture renders at 2x').toBe(2);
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
            { tall: width === 375, ...(held ? { held } : {}) },
          );
        },
        compared ? comparedWidths(screenId, capture.view) : screen.captureWidths,
      );
    });
});
