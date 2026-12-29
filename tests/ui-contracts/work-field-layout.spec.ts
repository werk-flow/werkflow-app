import { expect, test } from '@playwright/test';
import { fieldRecordLayout } from '../../lib/testing/drift/field-record-layout';
import { layoutFindings } from '../../lib/testing/drift/layout-measure';
import { inScope } from '../../lib/testing/drift/patterns';
import { switchScheme } from '../../lib/testing/scheme';
import { openContractFixture } from './open-fixture';

for (const scheme of ['light', 'dark'] as const)
  test(`the live field record passes the wide work layout in ${scheme} mode`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await switchScheme(page, scheme);
    await page.addInitScript(() => {
      window.uiContractDriftLayout = { page: 'field', fault: 'live-field', example: 'ready' };
    });
    await openContractFixture(page, 'drift-layouts', { stylesheet: true, heading: 'Wärmepumpe prüfen' });
    await page.getByRole('main').evaluate((main) => {
      main.style.marginInlineStart = '248px';
    });
    await expect(page.getByRole('button', { name: 'Einsatz abschließen' })).toBeVisible();
    const layout = fieldRecordLayout('ready');
    expect(
      await inScope(page, 'main', () =>
        layoutFindings(page, { pattern: layout.pattern, arrangement: layout[1920], selected: false }),
      ),
    ).toEqual([]);
  });
