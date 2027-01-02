import { expect, test, type Page, type Route } from '@playwright/test';
import { codeResendWait } from '@/components/auth/entry-words';
import { getPasswordConfirmationError } from '@/lib/validation/password';
import { appFonts } from './app-fonts';
import { openContractFixture } from './open-fixture';
import { contractSession, LONG_EXPIRED, sessionCookie } from './contract-session';
import { CONTRACT_SUPABASE_URL } from './supabase-contract-env';

// The reset and code pages in the sign-in layout's frame (auth-entry-boundaries.tsx). What a link's tokens may
// do and how a refused code marks its field is auth-url-session.spec.ts.

const HEADINGS = {
  confirm: 'Neues Passwort festlegen',
  reset: 'Neues Passwort festlegen',
  code: 'Verifizierungscode eingeben',
};

async function openEntry(page: Page, view: keyof typeof HEADINGS): Promise<void> {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.addInitScript(
    (seed) => {
      window.uiContractAuthEntry = seed;
    },
    { view },
  );
  await openContractFixture(page, 'auth-url-entry', {
    stylesheet: true,
    // The code's boxes ease into their desktop size, so a place read right after a resize is none of both.
    extraCss: `${appFonts()} [data-slot='input-otp-slot'] { transition: none; }`,
    heading: HEADINGS[view],
  });
  await page.evaluate(() => document.fonts.ready);
}

const ACCOUNT = '00000000-0000-4000-8000-000000000001';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

/** Presses the reset with both fields filled. */
async function submitPasswords(page: Page, password: string, confirmation: string): Promise<void> {
  await page.getByPlaceholder('Neues Passwort', { exact: true }).fill(password);
  await page.getByPlaceholder('Passwort wiederholen', { exact: true }).fill(confirmation);
  await page.getByRole('button', { name: 'Passwort zurücksetzen' }).click();
}

/** Shows the route's loading page, or the page again. */
async function showLoading(page: Page, loading: boolean): Promise<void> {
  await page.evaluate((next) => {
    window.uiContractAuthEntry.loading = next;
    window.dispatchEvent(new Event('ui-contract:auth-entry-phase'));
  }, loading);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(loading ? 0 : 1);
}

/** Where the logo, the title, the lead, the code's boxes and the button stand. */
const places = (page: Page) =>
  page.getByRole('main').evaluate((main) => {
    const top = (element: Element | null | undefined) => element && element.getBoundingClientRect().top;
    const head = main.querySelector('.wrap-anywhere');
    const actions = main.querySelector('[data-pattern-region="actions"]');
    return {
      logo: top(main.querySelector('a:has(img)')),
      title: top(head?.children[0]),
      lead: top(head?.children[1]),
      fields: top(main.querySelector('[data-pattern-region="fields"]')),
      button: top(actions?.firstElementChild),
      buttonHeight: actions?.getBoundingClientRect().height,
      resend: top(actions?.nextElementSibling),
      end: head?.parentElement?.getBoundingClientRect().bottom,
    };
  });

for (const view of ['confirm', 'code'] as const) {
  test(`${view}: from its loading page to the page, nothing moves`, async ({ page }) => {
    await openEntry(page, view);
    for (const width of [320, 375, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const ready = await places(page);
      await showLoading(page, true);
      expect(await places(page), `at ${width} px`).toEqual(ready);
      await showLoading(page, false);
    }
  });
}

test('a confirmation without an answer keeps the link and its button, and the next press goes on', async ({
  page,
}) => {
  await openEntry(page, 'confirm');
  await page.evaluate(() => {
    window.uiContractServices.callbackFailure = true;
  });
  const go = page.getByRole('button', { name: 'Weiter zum neuen Passwort' });
  await go.click();
  await expect(page.getByRole('alert')).toContainText('Dein Link ist wahrscheinlich noch gültig.');
  await page.evaluate(() => {
    window.uiContractServices.callbackFailure = false;
  });
  await go.click();
  await expect(page.getByRole('button', { name: 'Wird geprüft…' })).toBeDisabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => window.uiContractServices.navigation))
    .toEqual(['/reset-password']);
});

test('the check of the link holds the place of the password form, out of reach until it ends', async ({
  page,
}) => {
  let check: Route | undefined;
  await page.route(`${CONTRACT_SUPABASE_URL}/auth/v1/token**`, (route) => void (check = route));
  await page.context().addCookies([sessionCookie(contractSession(ACCOUNT, LONG_EXPIRED))]);
  await openEntry(page, 'reset');
  await expect(page.getByRole('main').getByText('Token wird überprüft…')).toBeVisible();
  const submit = page.getByRole('button', { name: 'Passwort zurücksetzen' });
  await expect(submit).toHaveCount(0);
  const checking = await places(page);

  await expect.poll(() => check !== undefined).toBe(true);
  await check?.fulfill({ headers: CORS, json: contractSession(ACCOUNT) });
  await expect(submit).toBeVisible();
  expect(await places(page)).toEqual(checking);
});

/** Auth's answer to a save it refuses; the client reads the code, never the sentence. */
const refusal = (status: number, code: string) => ({
  status,
  headers: CORS,
  json: { error_code: code, msg: 'Password or token is invalid' },
});

test('a confirmation that differs marks its field alone until either password changes', async ({ page }) => {
  await page.route(`${CONTRACT_SUPABASE_URL}/auth/v1/user**`, (route) =>
    route.fulfill(refusal(422, 'same_password')),
  );
  await page.context().addCookies([sessionCookie(contractSession(ACCOUNT))]);
  await openEntry(page, 'reset');
  const alert = page.getByRole('alert');
  await submitPasswords(page, 'Sommer2027', 'Sommer2027');
  await expect(alert).toHaveCount(1);
  const mismatch = getPasswordConfirmationError({ password: 'Sommer2027', confirmPassword: 'Sommer202' });
  await submitPasswords(page, 'Sommer2027', 'Sommer202');
  const confirmation = page.getByPlaceholder('Passwort wiederholen', { exact: true });
  await expect(confirmation).toBeFocused();
  await expect(confirmation).toHaveAccessibleDescription(mismatch ?? '');
  await expect(alert).toHaveText([mismatch ?? '']);
  await page.getByPlaceholder('Neues Passwort', { exact: true }).fill('Sommer2028');
  await expect(confirmation).toHaveAccessibleDescription('');
});

test('a refused password keeps the form, a link whose session ended offers a new one', async ({ page }) => {
  let answer = refusal(422, 'validation_failed');
  await page.route(`${CONTRACT_SUPABASE_URL}/auth/v1/user**`, (route) => route.fulfill(answer));
  await page.context().addCookies([sessionCookie(contractSession(ACCOUNT))]);
  await openEntry(page, 'reset');
  const newLink = page.getByRole('link', { name: 'Neuen Link anfordern' });
  await submitPasswords(page, 'Sommer2027', 'Sommer2027');
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(newLink).toHaveCount(0);
  answer = refusal(403, 'session_not_found');
  await submitPasswords(page, 'Sommer2027', 'Sommer2027');
  await expect(newLink).toBeVisible();
  await expect(page.getByPlaceholder('Neues Passwort', { exact: true })).toHaveCount(0);
});

test('a link whose session Auth no longer renews offers a new one at the first save', async ({ page }) => {
  await page.route(`${CONTRACT_SUPABASE_URL}/auth/v1/token**`, (route) =>
    route.fulfill(refusal(400, 'validation_failed')),
  );
  await page.context().addCookies([sessionCookie(contractSession(ACCOUNT))]);
  await openEntry(page, 'reset');
  await expect(page.getByRole('button', { name: 'Passwort zurücksetzen' })).toBeVisible();
  // The access token runs out while the form stands open.
  await page.context().addCookies([sessionCookie(contractSession(ACCOUNT, LONG_EXPIRED))]);
  await submitPasswords(page, 'Sommer2027', 'Sommer2027');
  await expect(page.getByRole('link', { name: 'Neuen Link anfordern' })).toBeVisible();
  await expect(page.getByPlaceholder('Neues Passwort', { exact: true })).toHaveCount(0);
});

test('a code goes out again only after the wait, which then starts anew, and the form stays where it is', async ({
  page,
}) => {
  await page.clock.install();
  const sent: Route[] = [];
  await page.route(`${CONTRACT_SUPABASE_URL}/auth/v1/resend**`, (route) => void sent.push(route));
  await openEntry(page, 'code');
  const main = page.getByRole('main');
  const resend = page.getByRole('button', { name: 'Erneut senden', exact: true });
  await expect(main.getByText(codeResendWait(60))).toBeVisible();
  await expect(resend).toHaveCount(0);
  const waiting = await places(page);

  await page.clock.fastForward(60_000);
  await expect(resend).toBeVisible();
  expect(await places(page)).toEqual(waiting);
  await resend.click();
  await expect(page.getByRole('button', { name: 'Sende erneut…' })).toBeDisabled();
  await expect.poll(() => sent.length).toBe(1);
  await sent[0]?.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: {} });
  await expect(main.getByText(codeResendWait(60))).toBeVisible();
  expect(await places(page)).toEqual(waiting);
  expect(sent).toHaveLength(1);
});
