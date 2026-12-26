import type { Page } from '@playwright/test';
import { showAppFonts } from '../audit/support/app-fonts';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';
import type { ComparisonExample } from './foundation-comparison';

export async function openComparison(page: Page, width: number, example: ComparisonExample) {
  await page.setViewportSize({ width, height: 800 });
  await page.addInitScript((value) => {
    window.comparisonExample = value;
  }, example);
  await openContractFixture(page, 'comparison', {
    stylesheet: true,
    heading:
      example === 'request'
        ? 'Heizkörper im Dachgeschoss bleiben kalt und die Heizung im Treppenhaus verliert über Nacht immer wieder Druck'
        : example === 'loading'
          ? 'Prüfung'
          : example === 'empty' || example === 'failed'
            ? 'RE-42'
            : 'Musterhandel Nord',
    extraCss: appFonts(),
  });
  await showAppFonts(page);
}
