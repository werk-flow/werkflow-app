import type { Page } from '@playwright/test';
import { billingQuerySchema, type MaintenanceBillingRow } from '@/lib/maintenance/billing-types';

export type BillingAnswers = [
  answered?: Promise<void> | ((settled: boolean) => Promise<void>),
  changed?: Partial<MaintenanceBillingRow>,
];

/** The route answers „Abrechnung“ with the fixture's visit, changed as asked, once `answered` settles. */
export async function answerBillingReads(
  page: Page,
  ...[answered = Promise.resolve(), changed = {}]: BillingAnswers
): Promise<void> {
  await page.route('http://localhost/api/background-read?**', async (route) => {
    const encoded = new URL(route.request().url()).searchParams.get('input');
    const input: unknown = JSON.parse(encoded ?? 'null');
    const query = billingQuerySchema.parse(input);
    await (typeof answered === 'function' ? answered(query.settled) : answered);
    const result = await page.evaluate((asked) => window.maintenanceBillingAccess.read(asked), {
      includeRows: query.includeRows,
      settled: query.settled,
    });
    if (result.success) result.page.rows = result.page.rows.map((row) => ({ ...row, ...changed }));
    await route.fulfill({
      status: result.success ? 200 : result.error === 'load_failed' ? 500 : 403,
      json: result,
    });
  });
}
