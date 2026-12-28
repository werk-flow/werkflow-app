import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import type { AuthUrlFixtureName } from './auth-url-boundaries';
import { CONTRACT_SESSION_COOKIE, CONTRACT_SUPABASE_URL } from './supabase-contract-env';
import { answerHeldWrite, loadContractBundle, openContractFixture } from './open-fixture';

const STORED_ACCOUNT = '00000000-0000-4000-8000-000000000001';
const LINKED_ACCOUNT = '00000000-0000-4000-8000-000000000002';
/** An unsigned token shaped like an Auth access token; the client reads its expiry and subject. */
function accessToken(account: string): string {
  const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');
  const claims = {
    sub: account,
    aud: 'authenticated',
    role: 'authenticated',
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
  return `${part({ alg: 'HS256', typ: 'JWT' })}.${part(claims)}.${part({ unsigned: true })}`;
}

/** Tokens of another account in the fragment of a link to an ordinary page. */
function tokenFragment(): string {
  return `#access_token=${accessToken(LINKED_ACCOUNT)}&refresh_token=linked-refresh&expires_in=3600&token_type=bearer&type=recovery`;
}

function storedSessionCookie(): string {
  const session = {
    access_token: accessToken(STORED_ACCOUNT),
    refresh_token: 'stored-refresh',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: {
      id: STORED_ACCOUNT,
      aud: 'authenticated',
      role: 'authenticated',
      app_metadata: {},
      user_metadata: {},
      created_at: '2026-01-01T00:00:00.000Z',
    },
  };
  return `base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`;
}

/** The account a bearer token names, as Auth would answer `/user` for it. */
function bearerAccount(authorization: string | undefined): string | null {
  const payload = authorization?.replace(/^Bearer /, '').split('.')[1];
  if (!payload) return null;
  const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString());
  return typeof claims === 'object' && claims !== null && 'sub' in claims && typeof claims.sub === 'string'
    ? claims.sub
    : null;
}

/**
 * Opens the fixture on a URL whose fragment carries tokens and returns every
 * Auth request that used the link's credentials. Auth answers each token for
 * its own account, so a client that redeems the link signs in as the linked
 * account, while a check of the stored session stays allowed.
 */
async function openWithTokenLink(
  page: Page,
  fixture: AuthUrlFixtureName,
  { storedSession }: { storedSession: boolean },
): Promise<string[]> {
  assertWorkspaceTestLock();
  const linkedCredentialUses: string[] = [];
  await page.route(`${CONTRACT_SUPABASE_URL}/**`, (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const account = bearerAccount(request.headers()['authorization']);
    if (account === LINKED_ACCOUNT || (request.postData() ?? '').includes('linked-refresh')) {
      linkedCredentialUses.push(path);
    }
    if (path === '/auth/v1/user' && account) {
      return route.fulfill({
        json: {
          id: account,
          aud: 'authenticated',
          role: 'authenticated',
          app_metadata: {},
          user_metadata: {},
          created_at: '2026-01-01T00:00:00.000Z',
        },
      });
    }
    return route.fulfill({ status: 400, json: { error: 'invalid_grant' } });
  });
  await page.route('http://localhost/ui-contracts**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  if (storedSession) {
    await page
      .context()
      .addCookies([{ name: CONTRACT_SESSION_COOKIE, value: storedSessionCookie(), url: 'http://localhost' }]);
  }
  await page.goto(`http://localhost/ui-contracts${tokenFragment()}`);
  await page.evaluate((name) => {
    window.uiContractFixture = name;
  }, fixture);
  await loadContractBundle(page);
  await expect(page.getByRole('heading', { name: 'Komponentenverträge' })).toBeVisible();
  return linkedCredentialUses;
}

async function sessionCookieNames(page: Page): Promise<string[]> {
  const cookies = await page.context().cookies('http://localhost');
  return cookies.map((cookie) => cookie.name).filter((name) => name.startsWith(CONTRACT_SESSION_COOKIE));
}

test('tokens in a link to an ordinary page neither sign in nor sign out the stored account', async ({
  page,
}) => {
  const linkedCredentialUses = await openWithTokenLink(page, 'auth-url-session', { storedSession: true });
  await expect(page.getByLabel('Angemeldetes Konto')).toHaveText(STORED_ACCOUNT);
  expect(await sessionCookieNames(page)).toEqual([CONTRACT_SESSION_COOKIE]);
  expect(linkedCredentialUses).toEqual([]);
});

test('the reset page signs nobody in from tokens in its link', async ({ page }) => {
  const linkedCredentialUses = await openWithTokenLink(page, 'auth-url-reset-form', { storedSession: false });
  await expect(page.getByRole('link', { name: 'Neuen Link anfordern' })).toBeVisible();
  await expect(page.getByLabel('Neues Passwort')).toHaveCount(0);
  expect(await sessionCookieNames(page)).toEqual([]);
  expect(linkedCredentialUses).toEqual([]);
});

test('the reset page lets the confirmed account set its password without using link tokens', async ({
  page,
}) => {
  const linkedCredentialUses = await openWithTokenLink(page, 'auth-url-reset-form', { storedSession: true });
  await expect(page.getByLabel('Neues Passwort')).toBeVisible();
  await expect(page.getByLabel('Passwort bestätigen')).toBeVisible();
  expect(await sessionCookieNames(page)).toEqual([CONTRACT_SESSION_COOKIE]);
  expect(linkedCredentialUses).toEqual([]);
});

/** The refused code: one sentence under its field, every box red, and the keyboard back in it. */
async function expectRefusedCode(page: Page, code: Locator, sentence: string): Promise<void> {
  const alert = page.getByRole('alert');
  await expect(alert).toHaveText(sentence);
  await expect(code).toBeFocused();
  await expect(code).toHaveAttribute('aria-invalid', 'true');
  await expect(code).toHaveAccessibleDescription(new RegExp(sentence.replaceAll('.', '\\.')));
  const red = await alert.evaluate((node) => getComputedStyle(node).color);
  const boxes = page.getByRole('main').locator('[data-slot="input-otp-slot"]');
  await expect(boxes).toHaveCount(6);
  await expect
    .poll(() => boxes.evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).borderTopColor)))
    .toEqual(Array(6).fill(red));
}

async function expectUnmarkedCode(page: Page, code: Locator, sentence: string): Promise<void> {
  await expect(page.getByRole('alert')).toHaveText(sentence);
  await expect(code).not.toHaveAttribute('aria-invalid');
}

/** Types another code while the first is being checked. The focus then rests elsewhere, so taking it would show. */
async function retypeCode(code: Locator, next: string): Promise<void> {
  // A full field would replace only its last digit.
  await code.clear();
  await code.fill(next);
  await code.blur();
}

async function expectUntouchedCode(page: Page, code: Locator, typed: string): Promise<void> {
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(code).not.toHaveAttribute('aria-invalid');
  await expect(code).not.toBeFocused();
  await expect(code).toHaveValue(typed);
}

/** A refusal as Auth sends it: the client reads the code only where the version header is exposed to the page. */
const authRefusal = (status: number, code: string) => ({
  status,
  headers: {
    'access-control-allow-origin': '*',
    'access-control-expose-headers': 'X-Supabase-Api-Version',
    'x-supabase-api-version': '2024-01-01',
  },
  json: { code, message: 'refused' },
});

/** Answers the check of a sign-in code and returns the codes that reached Auth. */
async function answerSignInCheck(page: Page, answer: (route: Route) => Promise<void>): Promise<unknown[]> {
  const checked: unknown[] = [];
  await page.route(`${CONTRACT_SUPABASE_URL}/auth/v1/verify`, (route) => {
    checked.push(route.request().postDataJSON());
    return answer(route);
  });
  return checked;
}
const SIGN_IN_CHECK = expect.objectContaining({ email: 'max@example.test', token: '123456', type: 'email' });

const INCOMPLETE = 'Bitte gib den vollständigen sechsstelligen Code ein.';

test('a sign-in code that is incomplete or refused marks its field until it is corrected', async ({
  page,
}) => {
  await openContractFixture(page, 'auth-url-code-form', { stylesheet: true });
  const checked = await answerSignInCheck(page, (route) => route.fulfill(authRefusal(403, 'otp_expired')));
  const code = page.getByRole('textbox', { name: 'Verifizierungscode' });
  const confirm = page.getByRole('button', { name: 'Code bestätigen' });
  await code.fill('12345');
  await confirm.click();
  await expectRefusedCode(page, code, INCOMPLETE);
  await code.press('6');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(code).not.toHaveAttribute('aria-invalid');
  await confirm.click();
  await expectRefusedCode(page, code, 'Der Code ist ungültig oder abgelaufen. Bitte versuche es erneut.');
  expect(checked).toEqual([SIGN_IN_CHECK]);
});

test('a refused sign-in code says nothing about the one typed meanwhile', async ({ page }) => {
  await openContractFixture(page, 'auth-url-code-form', { stylesheet: true });
  const held: Route[] = [];
  const checked = await answerSignInCheck(page, async (route) => void held.push(route));
  const code = page.getByRole('textbox', { name: 'Verifizierungscode' });
  const confirm = page.getByRole('button', { name: 'Code bestätigen' });
  const busy = page.getByRole('button', { name: 'Überprüfung läuft…' });
  await code.fill('111111');
  await confirm.click();
  await expect(busy).toBeDisabled();
  await expect.poll(() => held.length).toBe(1);
  await retypeCode(code, '222222');
  await held[0]?.fulfill(authRefusal(403, 'otp_expired'));
  await expect(confirm).toBeEnabled();
  await expectUntouchedCode(page, code, '222222');

  await confirm.click();
  await expect(busy).toBeDisabled();
  await expect.poll(() => held.length).toBe(2);
  await retypeCode(code, '333333');
  await held[1]?.fulfill(authRefusal(429, 'over_request_rate_limit'));
  await expectUnmarkedCode(page, code, 'Zu viele Versuche. Bitte warte etwas und versuche es dann erneut.');
  await expect(code).toHaveValue('333333');
  expect(checked).toEqual([
    expect.objectContaining({ token: '111111' }),
    expect.objectContaining({ token: '222222' }),
  ]);
});

for (const { cause, answer, sentence } of [
  {
    cause: 'a rate limit',
    answer: (route) => route.fulfill(authRefusal(429, 'over_request_rate_limit')),
    sentence: 'Zu viele Versuche. Bitte warte etwas und versuche es dann erneut.',
  },
  {
    cause: 'a fault of Auth',
    answer: (route) => route.fulfill(authRefusal(503, 'unexpected_failure')),
    sentence: 'Es ist ein unerwarteter Fehler aufgetreten. Bitte versuche es erneut.',
  },
  {
    cause: 'no connection to Auth',
    answer: (route) => route.abort('connectionrefused'),
    sentence: 'Es ist ein unerwarteter Fehler aufgetreten. Bitte versuche es erneut.',
  },
] satisfies { cause: string; answer: (route: Route) => Promise<void>; sentence: string }[]) {
  test(`${cause} during sign-in does not blame the code`, async ({ page }) => {
    await openContractFixture(page, 'auth-url-code-form', { stylesheet: true });
    const checked = await answerSignInCheck(page, answer);
    const code = page.getByRole('textbox', { name: 'Verifizierungscode' });
    await code.fill('123456');
    await page.getByRole('button', { name: 'Code bestätigen' }).click();
    await expectUnmarkedCode(page, code, sentence);
    expect(checked).toEqual([SIGN_IN_CHECK]);
  });
}

for (const { fixture, confirm, busy, wrong, spent } of [
  {
    fixture: 'auth-url-email-current',
    confirm: 'Code bestätigen',
    busy: 'Code wird geprüft…',
    wrong: 'Der eingegebene Code ist ungültig.',
    spent: 'Zu viele Versuche. Bitte warte etwas und fordere dann einen neuen Code an.',
  },
  {
    fixture: 'auth-url-email-new',
    confirm: 'Neue E-Mail-Adresse bestätigen',
    busy: 'Neue Adresse wird bestätigt…',
    wrong: 'Der Code für die neue E-Mail-Adresse ist ungültig.',
    spent: 'Zu viele falsche Versuche für die neue E-Mail-Adresse. Bitte starte die Änderung erneut.',
  },
] satisfies {
  fixture: AuthUrlFixtureName;
  confirm: string;
  busy: string;
  wrong: string;
  spent: string;
}[]) {
  test(`${fixture}: all six digits fit below the steps on a phone`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openContractFixture(page, fixture, { stylesheet: true });
    const code = page.getByRole('textbox', { name: 'Bestätigungscode', exact: true });
    await expect(code).toBeEditable();
    await code.focus();
    expect(
      await code.evaluate((node) => {
        const form = node.closest('form');
        return form && form.scrollWidth <= form.clientWidth;
      }),
    ).toBe(true);
    const cells = page.getByRole('main').locator('[data-slot="input-otp-slot"]');
    await expect(cells).toHaveCount(6);
    const boxes = await cells.evaluateAll((elements) =>
      elements.map((element) => {
        const { height, left, right, top } = element.getBoundingClientRect();
        return { height, left, right, top };
      }),
    );
    for (const box of boxes) {
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(375);
      expect(box.top).toBe(boxes[0]?.top);
    }
    const submit = page.getByRole('button', { name: confirm, exact: true });
    const cancel = page.getByRole('button', { name: 'E-Mail-Änderung abbrechen' });
    expect(await submit.evaluate((node) => node.getBoundingClientRect().bottom)).toBeLessThanOrEqual(
      await cancel.evaluate((node) => node.getBoundingClientRect().top),
    );
    const countdown = page.getByRole('button', { name: /^Erneut senden in / });
    await expect(countdown).toBeDisabled();
    await expect(countdown).toHaveCSS('opacity', '1');
    const first = boxes[0];
    if (!first) throw new Error('Missing first digit');
    const steps = page.getByRole('list');
    await expect(steps.getByRole('listitem')).toHaveCount(3);
    await expect(steps.locator('[aria-current="step"]')).toHaveCount(1);
    expect(await steps.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    expect(await steps.evaluate((node) => node.getBoundingClientRect().bottom)).toBeLessThan(first.top);
  });

  test(`${fixture}: a wrong code marks its field, any other refusal stays with the step`, async ({
    page,
  }) => {
    await openContractFixture(page, fixture, { stylesheet: true });
    const code = page.getByRole('textbox', { name: 'Bestätigungscode' });
    const send = page.getByRole('button', { name: confirm });
    await send.click();
    await expectRefusedCode(page, code, INCOMPLETE);
    await code.fill('123456');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await send.click();
    await expect(page.getByRole('button', { name: busy })).toBeDisabled();
    await answerHeldWrite(page, 'code');
    await expectRefusedCode(page, code, wrong);
    await send.click();
    await expect(page.getByRole('button', { name: busy })).toBeDisabled();
    await answerHeldWrite(page, 'fault');
    await expectUnmarkedCode(page, code, 'Ein unerwarteter Fehler ist aufgetreten.');
  });

  test(`${fixture}: a refused code says nothing about the one typed meanwhile`, async ({ page }) => {
    await openContractFixture(page, fixture, { stylesheet: true });
    const code = page.getByRole('textbox', { name: 'Bestätigungscode' });
    const send = page.getByRole('button', { name: confirm });
    await code.fill('111111');
    await send.click();
    await expect(page.getByRole('button', { name: busy })).toBeDisabled();
    await retypeCode(code, '222222');
    await answerHeldWrite(page, 'code');
    await expect(send).toBeEnabled();
    await expectUntouchedCode(page, code, '222222');

    await send.click();
    await expect(page.getByRole('button', { name: busy })).toBeDisabled();
    await retypeCode(code, '333333');
    await answerHeldWrite(page, 'fault');
    await expectUnmarkedCode(page, code, 'Ein unerwarteter Fehler ist aufgetreten.');
    await expect(code).toHaveValue('333333');
    const sent = await page.evaluate(() => window.uiContractWrites.calls.map((call) => call.input));
    expect(sent).toEqual(['111111', '222222']);
  });

  test(`${fixture}: too many wrong codes end the change and say so where it starts again`, async ({
    page,
  }) => {
    await openContractFixture(page, fixture, { stylesheet: true });
    await page.getByRole('textbox', { name: 'Bestätigungscode' }).fill('123456');
    await page.getByRole('button', { name: confirm }).click();
    await expect(page.getByRole('button', { name: busy })).toBeDisabled();
    await answerHeldWrite(page, 'attempts');
    const start = page.getByRole('button', { name: 'E-Mail-Adresse ändern' });
    await expect(start).toBeFocused();
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveText(spent);

    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Startet…' })).toBeDisabled();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await answerHeldWrite(page, 'cooldown');
    await expect(start).toBeEnabled();
    await expect(page.getByRole('alert')).toHaveText(
      'Bitte warte kurz, bevor du einen neuen Code anforderst.',
    );
  });
}

test('a refreshed page that finds no open change drops the old sentence and leaves the focus alone', async ({
  page,
}) => {
  await openContractFixture(page, 'auth-url-email-new', { stylesheet: true });
  await page.getByRole('textbox', { name: 'Bestätigungscode' }).fill('123456');
  await page.getByRole('button', { name: 'Neue E-Mail-Adresse bestätigen' }).click();
  await expect(page.getByRole('button', { name: 'Neue Adresse wird bestätigt…' })).toBeDisabled();
  await answerHeldWrite(page, 'pending');
  await expect(page.getByRole('status')).toContainText('Bestätigung der E-Mail-Änderung steht aus');

  const refresh = page.getByRole('button', { name: 'Status der E-Mail-Änderung prüfen', exact: true });
  await expect(refresh).toHaveText('Status der E-Mail-Änderung prüfen');

  await page.getByRole('button', { name: 'Seite neu lesen' }).dispatchEvent('click');
  const start = page.getByRole('button', { name: 'E-Mail-Adresse ändern' });
  await expect(start).toBeEnabled();
  await expect(start).not.toBeFocused();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
