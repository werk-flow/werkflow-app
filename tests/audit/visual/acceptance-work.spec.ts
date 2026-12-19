import { test } from '../support/fixtures';
import {
  ACCEPTANCE_BROWSER,
  captureAcceptance,
  settleAcceptanceEntries,
} from '../support/acceptance-captures';
import { roundCaptures } from '../support/acceptance-rounds';
import { WORK_OPENERS } from '../support/dialog-openers/work';

// Rendered acceptance captures of the inventory rounds (tests/audit/support/acceptance-rounds.ts):
// the Auftrag and Projekt dialogs. The spec imports only this area's
// openers, so a changed helper of another area does not select it.
// Tags: @AUDIT-VISUAL-ACCEPT, @ACCEPT <set>.

test.use(ACCEPTANCE_BROWSER);

test.afterEach(async ({}, testInfo) => {
  settleAcceptanceEntries(testInfo);
});

for (const set of roundCaptures('work')) {
  test.describe(`@AUDIT-VISUAL-ACCEPT @ACCEPT ${set.id}`, () => {
    for (const capture of set.captures)
      test(`@ACCEPT ${set.id} ${capture.id}`, async ({ rolePage, world, businessDate }, testInfo) => {
        const page = await rolePage(capture.role);
        await captureAcceptance({ page, world, businessDate, testInfo }, set.id, capture, {
          openers: WORK_OPENERS,
        });
      });
  });
}
