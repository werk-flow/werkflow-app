import { expect, test, type Locator, type Page } from '@playwright/test';
import type { SubscriptionView } from '@/lib/werkflow-billing/billing-view';
import { visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

// Einstellungen → Abonnement & Abrechnung: what an Admin can do in each state of the subscription, and that
// the next payment fails, and comes back, on its own.
const TITLE = 'Abonnement & Abrechnung';
const RENEWED: SubscriptionView = {
  state: { kind: 'active', renewsAt: '2027-02-15T09:00:00Z' },
  canCancel: true,
  canResume: false,
  canSubscribe: false,
};
const ENDING: SubscriptionView = {
  state: { kind: 'ending', endsAt: '2027-01-15T09:00:00Z' },
  canCancel: false,
  canResume: true,
  canSubscribe: false,
};
const ENDED: SubscriptionView = {
  state: { kind: 'ended', endedAt: '2026-12-15T09:00:00Z' },
  canCancel: false,
  canResume: false,
  canSubscribe: true,
};
const OUTLOOK: NonNullable<Window['billingOutlook']> = {
  success: true,
  outlook: {
    upcoming: { dueAt: '2027-01-15T09:00:00Z', amountCents: 49900 },
    paymentMethod: { kind: 'sepa_debit', lastFour: '3000' },
  },
};
const STORNO = {
  id: '00000000-0000-4000-8000-000000000013',
  number: 'MUSTER-0013',
  issueDate: '2026-12-16',
  isStorno: true,
  lineNames: ['WerkFlow Monatsabo'],
  servicePeriod: null,
  grossCents: -49900,
  dueCents: 0,
};

async function open(
  page: Page,
  {
    width = 1280,
    read,
    outlook = OUTLOOK,
    path = 'abonnement-abrechnung',
  }: {
    width?: number;
    read?: Window['billingRead'];
    outlook?: Window['billingOutlook'];
    path?: string;
  } = {},
) {
  await page.setViewportSize({ width, height: 800 });
  await page.addInitScript(
    (state) => {
      window.sidebarFitRole = 'admin';
      window.sidebarSettings = 'section';
      if (state.read !== undefined) window.billingRead = state.read;
      if (state.outlook) window.billingOutlook = state.outlook;
      if (location.pathname === '/ui-contracts')
        history.replaceState(null, '', `/einstellungen/${state.path}`);
    },
    { read, outlook, path },
  );
  await openContractFixture(page, 'sidebar-fit', {
    stylesheet: true,
    heading: path === 'kunden' ? 'Kunden' : TITLE,
  });
}
const main = (page: Page) => page.getByRole('main');
const fact = (page: Page, label: string) =>
  main(page).getByRole('term').filter({ hasText: label }).locator('xpath=following-sibling::dd');
const refreshTo = (page: Page, read: Window['billingRead']) =>
  page.evaluate(
    ({ next, event }) => {
      if (next === undefined) delete window.billingRead;
      else window.billingRead = next;
      window.dispatchEvent(new Event(event));
    },
    { next: read, event: ROUTE_REFRESH_EVENT },
  );
const retry = (region: Locator) => region.getByRole('button', { name: 'Erneut versuchen' });

test('cancelling asks first, keeps a refusal in the dialog, and can be taken back', async ({ page }) => {
  await open(page);
  await expect(main(page).getByText('Aktiv', { exact: true })).toBeVisible();
  await main(page).getByRole('button', { name: 'Abo kündigen' }).click();
  const question = page.getByRole('alertdialog', { name: 'Abo kündigen?' });
  await expect(question).toContainText('Dein Zugang läuft bis zum 15.01.2027');
  await question.getByRole('button', { name: 'Abo kündigen' }).click();
  await expectHeldWrite(page, 'cancel');
  await answerHeldWrite(page, 'stripe_unavailable');
  await expect(question.getByRole('alert')).toBeVisible();
  await question.getByRole('button', { name: 'Abo kündigen' }).click();
  await expectHeldWrite(page, 'cancel', 'cancel');
  await page.evaluate((subscription) => {
    window.billingRead = { subscription, invoices: [] };
  }, ENDING);
  await answerHeldWrite(page, null);
  await expect(question).toHaveCount(0);
  await expect(main(page).getByText('Gekündigt zum 15.01.2027')).toBeVisible();

  const takeBack = main(page).getByRole('button', { name: 'Kündigung zurücknehmen' });
  await takeBack.click();
  await expectHeldWrite(page, 'cancel', 'cancel', 'resume');
  await expect(takeBack).toBeDisabled();
  await answerHeldWrite(page, 'stripe_unavailable');
  await expect(main(page).getByRole('form', { name: 'Dein WerkFlow-Abo' }).getByRole('alert')).toBeVisible();
  await expect(takeBack).toBeEnabled();
});

test('a question left open goes when the subscription was cancelled elsewhere, and stays away', async ({
  page,
}) => {
  await open(page);
  await main(page).getByRole('button', { name: 'Abo kündigen' }).click();
  const question = page.getByRole('alertdialog', { name: 'Abo kündigen?' });
  await expect(question).toBeVisible();
  await refreshTo(page, { subscription: ENDING, invoices: [] });
  await expect(question).toHaveCount(0);
  await expect(main(page).getByText('Gekündigt zum 15.01.2027')).toBeVisible();
  await refreshTo(page, undefined);
  // Read by text alone: an open question would hide the page from a lookup by role.
  await expect(visibleText(page, 'Aktiv', true)).toBeVisible();
  await expect(question).toHaveCount(0);
});

test('a question whose date may be outdated waits for the retry, then names the renewed month', async ({
  page,
}) => {
  await open(page);
  await main(page).getByRole('button', { name: 'Abo kündigen' }).click();
  const question = page.getByRole('alertdialog', { name: 'Abo kündigen?' });
  const confirm = question.getByRole('button', { name: 'Abo kündigen' });
  await expect(confirm).toBeEnabled();
  await refreshTo(page, null);
  await expect(question.getByRole('status')).toContainText('konnten nicht aktualisiert werden');
  await expect(confirm).toBeDisabled();
  await page.evaluate((subscription) => {
    window.billingRead = { subscription, invoices: [] };
  }, RENEWED);
  await retry(question).click();
  await expect(question).toContainText('Dein Zugang läuft bis zum 15.02.2027');
  await expect(question.getByRole('status')).toHaveCount(0);
  await expect(confirm).toBeEnabled();
});

test('the next payment fails on its own, and its retry brings the date, the amount and the payment method', async ({
  page,
}) => {
  await open(page, { outlook: { success: false, error: 'stripe_unavailable' } });
  const failure = main(page).getByText('Nächste Zahlung konnte nicht geladen werden');
  await expect(failure).toBeVisible();
  await expect(main(page).getByRole('button', { name: /als PDF herunterladen/ })).toHaveCount(2);
  await page.evaluate((outlook) => {
    window.billingOutlook = outlook;
  }, OUTLOOK);
  await retry(main(page)).click();
  await expect(failure).toHaveCount(0);
  await expect(fact(page, 'Fällig am')).toHaveText('15.01.2027');
  await expect(fact(page, 'Betrag')).toHaveText('499,00 €');
  await expect(fact(page, 'Zahlungsart')).toHaveText('SEPA-Lastschrift, endet auf 3000');
});

test('an invoice opens as PDF, and a refusal stays on its row until the next try', async ({ page }) => {
  await open(page, { read: { subscription: ENDED, invoices: [STORNO] } });
  const row = main(page).getByRole('listitem').filter({ hasText: 'MUSTER-0013' });
  await expect(row).toContainText('Storno: WerkFlow Monatsabo');
  await expect(row).toContainText('Stornorechnung');
  const pdf = row.getByRole('button', { name: 'Rechnung MUSTER-0013 als PDF herunterladen' });
  await pdf.click();
  await expectHeldWrite(page, 'open-invoice');
  await answerHeldWrite(page, 'invoice_download_failed');
  await expect(row.getByRole('alert')).toBeVisible();
  await pdf.click();
  await expectHeldWrite(page, 'open-invoice', 'open-invoice');
  await expect(row.getByRole('alert')).toHaveCount(0);
  await answerHeldWrite(page, null);
  await expect(page).toHaveURL(/#rechnung$/);
});

test('an ended subscription leads to a new one, and no subscription keeps the invoices it had', async ({
  page,
}) => {
  await open(page, { read: { subscription: ENDED, invoices: [] } });
  const upgrade = main(page).getByRole('link', { name: 'Abo abschließen' });
  await expect(upgrade).toHaveAttribute('href', '/upgrade');
  await expect(main(page).getByText('Noch keine Rechnungen')).toBeVisible();
  const refresh = (read: Window['billingRead']) =>
    page.evaluate((next) => {
      window.billingRead = next ?? null;
      window.dispatchEvent(new Event('ui-contract:route-refresh'));
    }, read);
  await refresh({ subscription: null, invoices: [STORNO] });
  await expect(main(page).getByText('Noch kein Abo')).toBeVisible();
  await expect(upgrade).toHaveAttribute('href', '/upgrade');
  await expect(main(page).getByRole('listitem').filter({ hasText: 'MUSTER-0013' })).toBeVisible();
  // A failed refresh keeps them, and has nothing to keep without either.
  await refresh(null);
  await expect(main(page).getByText('MUSTER-0013')).toBeVisible();
  await expect(retry(main(page))).toHaveCount(1);
  await refresh({ subscription: null, invoices: [] });
  await expect(main(page).getByRole('heading', { name: 'Rechnungen', exact: true })).toHaveCount(0);
  await refresh(null);
  await expect(main(page).getByText('Abo und Rechnungen konnten nicht geladen werden')).toBeVisible();
  await expect(retry(main(page))).toBeVisible();
});

for (const width of [375, 1280])
  test(`the loading view holds the place of the page at ${width} px`, async ({ page }) => {
    await open(page, { width, path: 'kunden' });
    const places = () =>
      main(page)
        .locator('[data-slot="form-group"]')
        .evaluateAll((groups) =>
          groups.map((group) => {
            const { top, height } = group.getBoundingClientRect();
            return [Math.round(top), Math.round(height)];
          }),
        );
    await page
      .getByRole(width < 1024 ? 'navigation' : 'complementary', { name: 'Einstellungsbereiche' })
      .getByRole('link', { name: TITLE })
      .click();
    await expect(main(page).getByRole('heading', { name: 'Dein WerkFlow-Abo' })).toBeVisible();
    const waiting = main(page).locator('[data-slot="skeleton"]').filter({ visible: true });
    await expect(waiting).not.toHaveCount(0);
    const loading = await places();
    expect(loading).toHaveLength(3);
    await page.evaluate(() => window.sidebarSettingsLoaded?.());
    await expect(fact(page, 'Betrag')).toHaveText('499,00 €');
    await expect(waiting).toHaveCount(0);
    expect(await places()).toEqual(loading);
  });
