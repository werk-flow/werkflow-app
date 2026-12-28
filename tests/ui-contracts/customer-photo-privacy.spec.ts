import { expect, test, type Page, type Route } from '@playwright/test';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { appFonts } from './app-fonts';
import { choosePhoto } from './customer-photo-steps';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// „Datenschutz“ behind a photo link (docs/features/automations.md): it names the business of a link that opens
// something, never says why another one does not, and the way back loses nothing.

const SECRET = 'firstLink';
const BUSINESS = {
  name: 'Musterbetrieb Haustechnik GmbH',
  address: ['Musterweg 1', '12345 Musterstadt'],
  phone: '0221 5550100',
};
const UNKNOWN = 'Der Handwerksbetrieb, der Ihnen den Link oder den Code gegeben hat.';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const nextSection = (page: Page) => page.getByRole('heading', { name: 'Wofür brauchen wir Ihre Angaben?' });

type Answer = { status: number; body: object };
const opened = (state: string, business: object = BUSINESS): Answer => ({
  status: 200,
  body: { state, business, ...(state === 'ready' && { photos: [] }) },
});
const refused = (status: number, error: string): Answer => ({ status, body: { error } });

/** Holds each request for the business until the test answers it. */
async function holdBusiness(page: Page) {
  const held: Route[] = [];
  await page.route('**/api/fotos/oeffnen', (route) => void held.push(route));
  return async ({ status, body }: Answer) => {
    await expect.poll(() => held.length).toBe(1);
    await held.shift()?.fulfill({ status, json: body });
  };
}

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 375, height: 800 });
  await openContractFixture(page, 'customer-photos', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Geben Sie Ihren Code ein',
  });
}

/** Opens the page behind a link with `answer`, null for one that still waits for its first sending. */
async function openLink(page: Page, answer: string | null): Promise<void> {
  await open(page);
  await page.evaluate((secret) => {
    window.location.hash = secret;
  }, SECRET);
  await expectHeldWrite(page, 'open');
  await answerHeldWrite(page, answer);
}

async function openPrivacy(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Datenschutz', exact: true }).click();
  await expect(heading(page, 'Datenschutz')).toBeVisible();
}

const placeOf = async (page: Page) => (await nextSection(page).boundingBox())?.y;

test('„Zurück“ leads to the same step with the photo, its upload, every answer and word, and no address holds the secret', async ({
  page,
}) => {
  const answer = await holdBusiness(page);
  const sent: string[] = [];
  page.on('request', (request) => sent.push(request.url(), request.headers().referer ?? ''));
  await openLink(page, null);
  await button(page, 'Los geht’s').click();
  await button(page, 'Bad').click();
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  await page.getByRole('link', { name: 'Datenschutz', exact: true }).scrollIntoViewIfNeeded();
  const scrolled = await page.evaluate(() => window.scrollY);

  await openPrivacy(page);
  await expect(page).toHaveURL(`http://localhost/fotos/datenschutz#${SECRET}`);
  await answer(opened('ready'));
  await expect(visibleText(page, BUSINESS.name)).toBeVisible();
  // The photo arrives while the customer reads.
  await answerHeldWrite(page, null);
  await button(page, 'Zurück').click();
  await expect(page.getByRole('heading', { level: 1, name: /^Foto 1 von / })).toBeVisible();
  await expect(visibleText(page, 'Dieses Foto ist da.')).toBeVisible();
  await expect
    .poll(() =>
      page.getByRole('img', { name: /^Ihr Foto/ }).evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBe(200);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  await button(page, 'Weiter').click();
  await expect(page.getByRole('heading', { level: 1, name: /^Foto 2 von 2/ })).toBeVisible();
  await button(page, 'Ohne Foto weiter').click();
  const words = page.getByRole('textbox', { name: 'Beschreiben Sie es kurz' });
  await words.fill('Der Abfluss ist zu.');
  const choice = page.getByRole('radio', { name: 'Etwas ist kaputt' });
  await choice.check();
  await openPrivacy(page);
  await answer(opened('ready'));
  await button(page, 'Zurück').click();
  await expect(words).toHaveValue('Der Abfluss ist zu.');
  await expect(choice).toBeChecked();
  // The step stands as it was left: nothing asked for the link again, so nothing could fail or change meanwhile.
  expect(await page.evaluate(() => window.uiContractWrites.calls.map(({ kind }) => kind))).toEqual([
    'open',
    'storePhoto',
  ]);
  expect(sent.filter((address) => address.includes(SECRET))).toEqual([]);
});

test('„Zurück“ leads to the page of a link that a code just became', async ({ page }) => {
  await holdBusiness(page);
  await open(page);
  await page.getByRole('textbox', { name: 'Code' }).fill('ABCD2345');
  await button(page, 'Weiter').click();
  await expectHeldWrite(page, 'redeem');
  await answerHeldWrite(page, null);
  await expectHeldWrite(page, 'redeem', 'open');
  await answerHeldWrite(page, null);
  await expect(button(page, 'Los geht’s')).toBeVisible();
  await openPrivacy(page);
  await button(page, 'Zurück').click();
  await expect(button(page, 'Los geht’s')).toBeVisible();
  await expect(heading(page, 'Datenschutz')).toBeHidden();
});

test('a code refused while the customer reads „Datenschutz“ can be corrected and sent again on return', async ({
  page,
}) => {
  await open(page);
  const code = page.getByRole('textbox', { name: 'Code' });
  const submit = button(page, 'Weiter');
  await code.fill('ABCD2345');
  await submit.click();
  await expectHeldWrite(page, 'redeem');
  await expect(code).not.toBeEditable();
  await expect(submit).toBeDisabled();
  await openPrivacy(page);
  await answerHeldWrite(page, 'photo_link_invalid');
  await expect(textInDom(page, 'Dieser Code passt nicht.')).toHaveCount(1);
  await button(page, 'Zurück').click();
  await expect(code).toBeEditable();
  await expect(submit).toBeEnabled();
  await code.fill('ABCD2346');
  await submit.click();
  await expectHeldWrite(page, 'redeem', 'redeem');
  await answerHeldWrite(page, null);
  await expectHeldWrite(page, 'redeem', 'redeem', 'open');
  await answerHeldWrite(page, null);
  await expect(button(page, 'Los geht’s')).toBeVisible();
});

test('a code that becomes a link while the customer reads opens it on the way back', async ({ page }) => {
  await open(page);
  await page.getByRole('textbox', { name: 'Code' }).fill('ABCD2345');
  await button(page, 'Weiter').click();
  await expectHeldWrite(page, 'redeem');
  await openPrivacy(page);
  await answerHeldWrite(page, null);
  await button(page, 'Zurück').click();
  await expectHeldWrite(page, 'redeem', 'open');
  await answerHeldWrite(page, null);
  await expect(button(page, 'Los geht’s')).toBeVisible();
  expect(new URL(page.url()).hash).toBe('#fromCode');
  // The address of „Datenschutz“ stayed its own.
  await page.goForward();
  await expect(heading(page, 'Datenschutz')).toBeVisible();
  await expect(page).toHaveURL('http://localhost/fotos/datenschutz');
});

test('the business takes the place that was kept for it, and what it did not save is left out', async ({
  page,
}) => {
  const answer = await holdBusiness(page);
  await openLink(page, null);
  await openPrivacy(page);
  // The text waits for nothing.
  await expect(
    visibleText(page, 'Entwurf: Dieser Text wird noch rechtlich geprüft und ergänzt.'),
  ).toBeVisible();
  await expect(visibleText(page, 'Wird aus Ihrer Anfrage kein Auftrag: 90 Tage')).toBeVisible();
  const place = await placeOf(page);
  await answer(opened('ready'));
  for (const line of [BUSINESS.name, ...BUSINESS.address])
    await expect(visibleText(page, line)).toBeVisible();
  const call = page.getByRole('link', { name: 'Telefon 0221 5550100' });
  await expect(call).toHaveAttribute('href', 'tel:02215550100');
  expect((await call.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect(await placeOf(page)).toBe(place);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  await button(page, 'Zurück').click();
  await openPrivacy(page);
  await answer(opened('ready', { ...BUSINESS, address: [], phone: null }));
  await expect(visibleText(page, BUSINESS.name)).toBeVisible();
  await expect(page.getByRole('link', { name: /^Telefon/ })).toHaveCount(0);
  expect(await placeOf(page)).toBe(place);
});

test('a long note after the phone number wraps inside the privacy page', async ({ page }) => {
  const answer = await holdBusiness(page);
  await openLink(page, null);
  await openPrivacy(page);
  const phone = '0221 5550100 (Zentrale, Montag bis Freitag von 8 bis 18 Uhr)';
  await answer(opened('ready', { ...BUSINESS, phone }));
  const call = page.getByRole('link', { name: `Telefon ${phone}` });
  await expect(call).toBeVisible();
  expect(await call.evaluate((link) => link.scrollWidth)).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('returning from privacy keeps the words and notices when the office took the request back', async ({
  page,
}) => {
  const answer = await holdBusiness(page);
  await openLink(page, 'asked');
  const words = page.getByRole('textbox', { name: 'Möchten Sie etwas dazu schreiben?' });
  await words.fill('Es tropft unten.');
  await openPrivacy(page);
  await answer(opened('ready'));
  await button(page, 'Zurück').click();
  await expectHeldWrite(page, 'open', 'open');
  await answerHeldWrite(page, 'asked');
  await expect(words).toHaveValue('Es tropft unten.');
  await openPrivacy(page);
  await answer(opened('withdrawn'));
  await button(page, 'Zurück').click();
  await expectHeldWrite(page, 'open', 'open', 'open');
  await answerHeldWrite(page, 'withdrawn');
  await expect(heading(page, 'Sie müssen nichts mehr schicken')).toBeVisible();
  await expect(visibleText(page, 'Es tropft unten.')).toBeVisible();
  await expect(button(page, 'Absenden')).toHaveCount(0);
});

for (const [state, title] of [
  ['sent', 'Alles ist angekommen'],
  ['withdrawn', 'Sie müssen nichts mehr schicken'],
] as const)
  test(`the business stands there too when the link's page says „${title}“`, async ({ page }) => {
    const answer = await holdBusiness(page);
    await openLink(page, state);
    await expect(heading(page, title)).toBeVisible();
    await openPrivacy(page);
    await answer(opened(state === 'sent' ? 'received' : 'withdrawn'));
    await expect(visibleText(page, BUSINESS.name)).toBeVisible();
  });

test('a link that opens nothing reads like no link at all', async ({ page }) => {
  const answer = await holdBusiness(page);
  await openLink(page, 'photo_link_invalid');
  await openPrivacy(page);
  await answer(refused(404, 'photo_link_invalid'));
  await expect(visibleText(page, UNKNOWN)).toBeVisible();
  const invalid = await page.getByRole('main').innerText();
  // The same page opened without a link asks the server for nothing.
  await page.evaluate(() => {
    window.location.hash = '';
  });
  await expect(visibleText(page, UNKNOWN)).toBeVisible();
  expect(await page.getByRole('main').innerText()).toBe(invalid);
});

test('a business that could not load says so with another try, and a limit names itself', async ({
  page,
}) => {
  const answer = await holdBusiness(page);
  await openLink(page, null);
  await openPrivacy(page);
  await answer(refused(503, 'unavailable'));
  await expect(page.getByRole('alert')).toContainText('Name und Anschrift konnten nicht geladen werden');
  await expect(textInDom(page, UNKNOWN)).toHaveCount(0);
  await button(page, 'Erneut versuchen').click();
  await answer(refused(429, 'too_many_for_link'));
  await expect(page.getByRole('alert')).toContainText('in einer Stunde 60-mal benutzt');
  await button(page, 'Erneut versuchen').click();
  await answer(opened('ready'));
  await expect(visibleText(page, BUSINESS.name)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a second visit shows the business at once, and keeps it when it cannot be read again', async ({
  page,
}) => {
  const answer = await holdBusiness(page);
  await openLink(page, null);
  await openPrivacy(page);
  await answer(opened('ready'));
  await expect(visibleText(page, BUSINESS.name)).toBeVisible();
  await button(page, 'Zurück').click();
  await openPrivacy(page);
  await expect(visibleText(page, BUSINESS.name)).toBeVisible();
  await answer(refused(503, 'unavailable'));
  await expect(page.getByRole('alert')).toContainText('Name und Anschrift konnten nicht geladen werden');
  await expect(visibleText(page, BUSINESS.name)).toBeVisible();
  await button(page, 'Erneut versuchen').click();
  await answer(opened('ready'));
  await expect(page.getByRole('alert')).toHaveCount(0);
});
