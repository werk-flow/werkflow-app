import { expect, test, type Page } from '@playwright/test';
import { expectNoSidewaysOverflow, nextFrames } from '../audit/support/layout-measure';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The screens before a person has a company in the app: the onboarding pages on held identity actions
// (onboarding-boundaries.tsx), then the way to Stripe Checkout, /upgrade and /upgrade/abgebrochen, on
// payment actions that open nothing (organization-checkout-boundaries.tsx).

const ORGANIZATION_ID = '10000000-0000-4000-8000-000000000001';
const SCREENS = [
  { fixture: 'checkout-first', heading: 'WerkFlow abonnieren', call: { kind: 'first', input: null } },
  {
    fixture: 'checkout-existing',
    heading: 'WerkFlow abonnieren',
    call: { kind: 'existing', input: ORGANIZATION_ID },
  },
  {
    fixture: 'checkout-cancelled',
    heading: 'Neue Organisation erstellen',
    call: { kind: 'further', input: ORGANIZATION_ID },
  },
] as const;

const pay = (page: Page) => page.getByRole('button', { name: 'Weiter zur Zahlung' });
const pending = (page: Page) => page.getByRole('button', { name: 'Wird geöffnet…' });

async function open(page: Page, screen: (typeof SCREENS)[number], width = 375): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await openContractFixture(page, screen.fixture, {
    stylesheet: true,
    extraCss: appFonts(),
    heading: screen.heading,
  });
  await page.evaluate(() => document.fonts.ready);
}

/** What each filled primary action says. */
const filledActions = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('main [data-slot="button"].bg-primary')].map(
      (action) => action.textContent,
    ),
  );

const ONBOARDING_HEADINGS = {
  start: 'Willkommen bei WerkFlow',
  join: 'Organisation beitreten',
  create: 'Lass uns deine Organisation erstellen',
  prestart: 'Dein Start bei WerkFlow',
  'join-dialog': 'Organisation beitreten',
};
async function openOnboarding(page: Page, screen: Window['uiContractOnboarding']): Promise<void> {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.addInitScript((seed) => {
    window.uiContractOnboarding = seed;
  }, screen);
  await openContractFixture(page, 'onboarding', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: ONBOARDING_HEADINGS[screen.view],
  });
  await page.evaluate(() => document.fonts.ready);
}

/** Top and height of each match in reading order; a label without the padding that makes it a 44 px target. */
const rows = (page: Page, selector: string) =>
  page
    .getByRole('main')
    .locator(selector)
    .evaluateAll((elements) =>
      elements.map((element) => {
        const { y, height } = element.getBoundingClientRect();
        const { paddingTop, paddingBottom } = getComputedStyle(element);
        const [above, below] = element.matches('label')
          ? [Number.parseFloat(paddingTop), Number.parseFloat(paddingBottom)]
          : [0, 0];
        return {
          y: Math.round((y + above) * 2) / 2,
          height: Math.round((height - above - below) * 2) / 2,
        };
      }),
    );

/** The address the page leaves for with a full load; the load itself never happens. */
async function leavesFor(page: Page): Promise<string[]> {
  const left: string[] = [];
  await page.route('**/dashboard**', async (route) => {
    const { pathname, search } = new URL(route.request().url());
    left.push(pathname + search);
    await route.fulfill({ status: 204 });
  });
  return left;
}

test('onboarding start: two ways on with one filled, and the account goes only after a confirmation', async ({
  page,
}) => {
  await openOnboarding(page, { view: 'start' });
  await expectNoSidewaysOverflow(page, 'start');
  expect(await filledActions(page)).toEqual(['Admin werden']);
  await expect(page.getByRole('link', { name: 'Organisation erstellen' })).toHaveAttribute(
    'href',
    '/upgrade',
  );
  await expect(page.getByRole('link', { name: 'Organisation beitreten' })).toHaveAttribute(
    'href',
    '/onboarding/join-organization',
  );

  await page.getByRole('button', { name: 'Konto löschen' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Konto löschen?' });
  await expect(dialog.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
  await dialog.getByRole('button', { name: 'Konto löschen' }).click();
  await expectHeldWrite(page, 'delete');
  await expect(dialog.getByRole('button', { name: 'Wird gelöscht…' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await answerHeldWrite(page, 'has_memberships');
  await expect(dialog.getByRole('alert')).toHaveText(
    'Du kannst dein Konto nicht löschen, da du Mitglied einer Organisation bist.',
  );
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog).toHaveCount(0);
});

test('onboarding create: a name too short stops at its field, a refusal keeps the name, and success leaves', async ({
  page,
}) => {
  await openOnboarding(page, { view: 'create' });
  const left = await leavesFor(page);
  const name = page.getByRole('textbox', { name: 'Name der Organisation' });
  const submit = page.getByRole('button', { name: 'Organisation erstellen' });
  expect(await filledActions(page)).toEqual(['Organisation erstellen']);

  await name.fill('A');
  await submit.click();
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription('Der Name muss mindestens 2 Zeichen lang sein.');
  await name.fill('Muster Haustechnik GmbH');
  await expect(name).toHaveAccessibleDescription('');
  await submit.click();
  await expect(page.getByRole('button', { name: 'Wird erstellt…' })).toBeDisabled();
  await expectHeldWrite(page, 'create');
  await answerHeldWrite(page, 'name_taken');
  const alert = page.getByRole('alert');
  await expect(alert).toHaveText('Du hast bereits eine Organisation mit diesem Namen.');
  await expect(name).toHaveValue('Muster Haustechnik GmbH');
  // The standalone form's rhythm: 24 px from the failure to a button of 52 px on the phone and 36 on desktop.
  await nextFrames(page);
  for (const [width, height] of [
    [375, 52],
    [1280, 36],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    const message = await alert.boundingBox();
    const button = await submit.boundingBox();
    if (!message || !button) throw new Error('The submit or its failure has no box.');
    expect(button.height).toBe(height);
    expect(button.y - (message.y + message.height)).toBeCloseTo(24, 1);
  }

  await submit.click();
  await expect(alert).toHaveCount(0);
  await expectHeldWrite(page, 'create', 'create');
  await answerHeldWrite(page, null);
  await expect.poll(() => left).toEqual(['/dashboard?created=10000000-0000-4000-8000-000000000002']);
  await expect(page.getByRole('button', { name: 'Wird erstellt…' })).toBeDisabled();
});

test('onboarding join: the code is checked, asked once and kept after a refusal, and a request can be taken back', async ({
  page,
}) => {
  await openOnboarding(page, { view: 'join' });
  const code = page.getByRole('textbox', { name: 'Organisationscode' });
  const submit = page.getByRole('button', { name: 'Beitritt anfragen' });
  expect(await filledActions(page)).toEqual(['Beitritt anfragen']);
  await expect(page.getByRole('link', { name: 'Zurück' })).toHaveAttribute('href', '/onboarding/start');

  await submit.click();
  await expect(code).toBeFocused();
  await expect(code).toHaveAccessibleDescription('Bitte gib einen Organisationscode ein.');
  await code.fill('abc123');
  await code.press('Enter');
  await expect(submit).toBeDisabled();
  await expectHeldWrite(page, 'request');
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([
    { kind: 'request', input: 'ABC123' },
  ]);
  await answerHeldWrite(page, 'too_many_attempts');
  await expect(page.getByRole('alert')).toHaveText(
    'Zu viele Fehlversuche. Bitte versuche es in einer Stunde erneut.',
  );
  await expect(code).toHaveValue('ABC123');

  await submit.click();
  await expectHeldWrite(page, 'request', 'request');
  await answerHeldWrite(page, null);
  await expect(
    page.getByRole('main').getByText('Deine Anfrage wartet auf Freigabe durch Muster Haustechnik GmbH.'),
  ).toBeVisible();
  await expect(code).toHaveCount(0);
  const withdraw = page.getByRole('button', { name: 'Anfrage zurückziehen' });
  await withdraw.click();
  await expect(withdraw).toBeDisabled();
  await expectHeldWrite(page, 'request', 'request', 'withdraw');
  await answerHeldWrite(page, 'request_not_pending');
  await expect(page.getByRole('alert')).toHaveText(
    'Die Anfrage ist nicht mehr offen. Sie wurde gerade entschieden.',
  );
  await withdraw.click();
  await expectHeldWrite(page, 'request', 'request', 'withdraw', 'withdraw');
  await answerHeldWrite(page, null);
  await expect(code).toHaveValue('');
});

test('onboarding join: an approval found while waiting opens the company, and a refusal offers the code again', async ({
  page,
}) => {
  const organizationName = 'Sanitär-Heizungs-Klimatechnik Musterbetriebsgesellschaft mbH';
  await openOnboarding(page, { view: 'join', latest: 'declined', organizationName });
  await expect(
    page.getByRole('main').getByText(`${organizationName} hat deine Anfrage abgelehnt.`),
  ).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Organisationscode' })).toBeEditable();
  await expectNoSidewaysOverflow(page, 'declined');

  const left = await leavesFor(page);
  await openOnboarding(page, { view: 'join', latest: 'pending', liveStatus: 'approved', organizationName });
  await expect(page.getByRole('status')).toContainText(`${organizationName} hat deine Anfrage freigegeben.`);
  await expect.poll(() => left).toEqual(['/dashboard?joined=10000000-0000-4000-8000-000000000001']);
  await expectNoSidewaysOverflow(page, 'approved');
});

test('the switcher asks for a company with the same code field and shows the waiting request in its dialog', async ({
  page,
}) => {
  await openOnboarding(page, { view: 'join-dialog' });
  const dialog = page.getByRole('dialog', { name: 'Organisation beitreten' });
  await dialog.getByRole('textbox', { name: 'Organisationscode' }).fill('abc123');
  await dialog.getByRole('button', { name: 'Beitritt anfragen' }).click();
  await expectHeldWrite(page, 'request');
  await page.keyboard.press('Escape');
  await answerHeldWrite(page, null);
  await expect(
    dialog.getByText('Deine Anfrage wartet auf Freigabe durch Muster Haustechnik GmbH.'),
  ).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Anfrage zurückziehen' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Fertig' }).click();
  await expect(dialog).toHaveCount(0);
});

/** Shows the wait for the layout's guard, the route's loading page, or the page itself. */
async function showPhase(page: Page, phase: 'guard' | 'loading' | undefined): Promise<void> {
  await page.evaluate((next) => {
    if (next) window.uiContractOnboarding.phase = next;
    else delete window.uiContractOnboarding.phase;
    window.dispatchEvent(new Event('ui-contract:onboarding-phase'));
  }, phase);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(phase ? 0 : 1);
}
const LOGO = 'a:has(img)';
const PLACEHOLDERS = `:is(${LOGO}, [data-slot="skeleton"])`;
// A small phone, two common phones, a width between, and the desktop: the texts wrap differently at each.
const WIDTHS = [320, 375, 430, 520, 1280];

for (const view of ['start', 'join', 'create'] as const) {
  test(`onboarding ${view}: from the guard's wait to the page, the logo and every block stay where they are`, async ({
    page,
  }) => {
    await openOnboarding(page, { view });
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const ready = await rows(
        page,
        `:is(${LOGO}, h1, h1 + *, h2, label, input, p, button, [data-slot="button"])`,
      );
      for (const phase of ['guard', 'loading'] as const) {
        await showPhase(page, phase);
        expect(await rows(page, PLACEHOLDERS), `${phase} at ${width} px`).toEqual(ready);
      }
      await showPhase(page, undefined);
    }
  });
}

// How many tasks follow is known only after the read, so the whole column may move then, but nothing in its head.
test('onboarding prestart: the wait and the loading page are one, and hold the head, the note and the upload as the page draws them', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractOwnPersonnel = { rejectRead: false, data: { prestart: true } };
  });
  await openOnboarding(page, { view: 'prestart' });
  const upload = page.getByRole('button', { name: 'Nachweis hochladen' });
  await expect(upload).toBeVisible();
  expect(await filledActions(page)).toEqual([]);
  /** The logo, the title, the text, the section's title, its note and the upload, measured from the logo. */
  const head = (all: Awaited<ReturnType<typeof rows>>) =>
    all.slice(0, 6).map(({ y, height }) => ({ y: y - (all[0]?.y ?? 0), height }));
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const ready = await rows(page, `:is(${LOGO}, h1, h1 + *, h2, h3, p, button)`);
    await showPhase(page, 'guard');
    const waiting = await rows(page, PLACEHOLDERS);
    await showPhase(page, 'loading');
    const loading = await rows(page, PLACEHOLDERS);
    expect(waiting, `${width} px`).toEqual(loading);
    expect(head(loading), `${width} px`).toEqual(head(ready));
    await showPhase(page, undefined);
    await expect(upload).toBeVisible();
  }
});

/** Every block of the column in reading order with its box; the actions count as whole blocks. */
async function blocks(page: Page) {
  return page.evaluate(() => {
    const column = document.querySelector('main > div');
    if (!column) throw new Error('The screen has no column.');
    return [...column.querySelectorAll('h1, p, section, h2, ul, li, section > div, section > div > *')]
      .filter((block) => !block.closest('[role="alert"]'))
      .map((block) => {
        const { x, y, width, height } = block.getBoundingClientRect();
        return { x, y, width, height };
      });
  });
}

for (const screen of SCREENS) {
  test(`${screen.fixture}: one filled button starts its own Checkout once, and a failure below it leaves the screen usable`, async ({
    page,
  }) => {
    await open(page, screen);
    await expectNoSidewaysOverflow(page, screen.fixture);
    expect(await filledActions(page)).toEqual(['Weiter zur Zahlung']);

    // A second press before the answer starts nothing.
    await pay(page).dblclick();
    await expect(pending(page)).toBeDisabled();
    await expect(pending(page)).toHaveAttribute('aria-busy', 'true');
    await pending(page).click({ force: true });
    await expectHeldWrite(page, screen.call.kind);
    expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([screen.call]);

    await answerHeldWrite(page, 'checkout_in_progress');
    const alert = page.getByRole('alert');
    await expect(alert).toHaveText('Die Zahlung wird gerade schon geöffnet. Versuche es gleich noch einmal.');
    await expect(pay(page)).toBeEnabled();
    // A pressed button sinks 2 px and takes 100 ms to come back up: measure it at rest.
    await nextFrames(page);
    const button = await pay(page).boundingBox();
    const message = await alert.boundingBox();
    const firstLine = await alert.evaluate((element) => {
      const text = document.createRange();
      text.selectNodeContents(element);
      return text.getClientRects()[0]?.x;
    });
    if (!button || !message) throw new Error('The action or its failure has no box.');
    expect(message.y - (button.y + button.height)).toBeCloseTo(8, 1);
    expect(firstLine).toBeCloseTo(button.x, 1);
    if (screen.fixture === 'checkout-cancelled')
      await expect(page.getByRole('link', { name: 'Zurück zu WerkFlow' })).toHaveAttribute(
        'href',
        '/dashboard',
      );

    // The next try clears the failure, and a lost connection shows one again.
    await pay(page).click();
    await expect(alert).toHaveCount(0);
    await expectHeldWrite(page, screen.call.kind, screen.call.kind);
    await answerHeldWrite(page, 'thrown');
    await expect(alert).toHaveText('Die Zahlung konnte nicht gestartet werden. Bitte versuche es erneut.');
    await expect(pay(page)).toBeEnabled();
  });
}

// Without `checkout-existing`: its first sentence carries the company's name, which no loading page knows,
// so a name of another length than the standard sentence moves the column by the lines it adds or saves.
for (const screen of [SCREENS[0], SCREENS[2]]) {
  test(`${screen.fixture}: the loading page holds every block where the screen draws it`, async ({
    page,
  }) => {
    await open(page, screen);
    const toggle = () => page.evaluate(() => window.dispatchEvent(new Event('ui-contract:checkout-loading')));
    // A small phone, the phone, a width between, and the desktop: the texts wrap differently at each.
    for (const width of [320, 375, 520, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const ready = await blocks(page);
      await toggle();
      await expect(page.getByRole('heading')).toHaveCount(0);
      expect(await blocks(page), `${width} px`).toEqual(ready);
      await toggle();
      await expect(pay(page)).toBeVisible();
    }
  });
}
