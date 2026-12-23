import { expect, test, type Page } from '@playwright/test';
import { expectNoSidewaysOverflow, nextFrames } from '../audit/support/layout-measure';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The screens on the way to Stripe Checkout, /upgrade and /upgrade/abgebrochen, on payment actions that
// open nothing (organization-checkout-boundaries.tsx).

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
