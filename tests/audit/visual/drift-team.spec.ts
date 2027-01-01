import { convertedScreens, expectConvertedScreen } from '../support/drift/converted-screens';
import { test } from '../support/fixtures';

// Holds the converted screens of the office, the field and support to Grundlagen and their pattern
// (docs/technical/drift-guard.md). Every product change runs it. Tag: @AUDIT-VISUAL.
test.describe('@AUDIT-VISUAL converted screens hold to Grundlagen and their pattern', () => {
  for (const screen of convertedScreens('team'))
    test(`${screen.id} has no drift`, async ({ rolePage, browser, baseURL, world }, testInfo) => {
      await expectConvertedScreen({ rolePage, browser, baseURL, world }, screen, testInfo);
    });
});
