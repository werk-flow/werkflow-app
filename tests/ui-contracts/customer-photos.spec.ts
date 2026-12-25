import { expect, test, type Page } from '@playwright/test';
import { visibleText } from '../golden/support/steps/shared';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The page behind a photo link (docs/features/automations.md): the gas warning never waits, every step can be passed
// without an answer, and nothing a customer typed is lost when a call fails.

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const inputs = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.map(({ input }) => input));

/** Opens the page without a link, which asks for a code. */
async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 375, height: 800 });
  await openContractFixture(page, 'customer-photos', {
    stylesheet: true,
    heading: 'Geben Sie Ihren Code ein',
  });
}

async function openLink(page: Page, answer: string | null): Promise<void> {
  await open(page);
  await page.evaluate(() => {
    window.location.hash = 'firstLink';
  });
  await expectHeldWrite(page, 'open');
  await expect(visibleText(page, 'Riecht es nach Gas?')).toBeVisible();
  await answerHeldWrite(page, answer);
}

async function openContact(page: Page): Promise<void> {
  await openLink(page, null);
  await press(page, 'Los geht’s');
  await press(page, 'Wasser oder Abfluss');
  await page.getByRole('radio', { name: 'Küche', exact: true }).click();
  await page.getByRole('textbox', { name: 'Beschreiben Sie es kurz' }).fill('Unter der Spüle tropft es.');
  await press(page, 'Weiter');
  await expect(heading(page, 'Wo sind Sie zu erreichen?')).toBeVisible();
}

test('a failed sending keeps every field, and the repeat sends the same entry', async ({ page }) => {
  await openContact(page);
  await page.getByRole('textbox', { name: 'Straße und Hausnummer' }).fill('Musterweg 5');
  await page.getByRole('textbox', { name: 'Postleitzahl' }).fill('12345');
  await page.getByRole('textbox', { name: 'Ort', exact: true }).fill('Musterstadt');
  const phone = page.getByRole('textbox', { name: 'Telefon' });
  await phone.fill('0170/5550109');
  // Enter sends before the field was left and rewrote its number.
  await phone.press('Enter');
  await expectHeldWrite(page, 'open', 'send');
  await answerHeldWrite(page, 'unavailable');
  await expect(page.getByRole('alert')).toContainText('sind aber noch da.');
  await phone.focus();
  await phone.blur();
  await press(page, 'Absenden');
  await expectHeldWrite(page, 'open', 'send', 'send');
  const [, first, repeat] = await inputs(page);
  expect(first).toEqual({
    token: 'firstLink',
    topic: 'wasser',
    answers: { ort: 'kueche' },
    text: 'Unter der Spüle tropft es.',
    street: 'Musterweg 5',
    postalCode: '12345',
    city: 'Musterstadt',
    phone: '0170 5550109',
  });
  expect(repeat).toEqual(first);
  await answerHeldWrite(page, null);
  await expect(heading(page, 'Alles ist angekommen')).toBeVisible();
  expect(await page.evaluate(() => window.sessionStorage.length)).toBe(0);
});

test('every step can be passed without an answer', async ({ page }) => {
  await openLink(page, null);
  await press(page, 'Los geht’s');
  await press(page, 'Heizung');
  await press(page, 'Trotzdem weiter');
  await press(page, 'Absenden');
  await expect(visibleText(page, 'Hier fehlt noch die Straße.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Straße und Hausnummer' })).toBeFocused();
  await press(page, 'Trotzdem senden');
  await expectHeldWrite(page, 'open', 'send');
  expect((await inputs(page))[1]).toMatchObject({ topic: 'heizung', answers: {}, text: '', phone: '' });
});

test('another topic drops the answers of the first and keeps the own words', async ({ page }) => {
  await openContact(page);
  await press(page, 'Zurück');
  await press(page, 'Zurück');
  await press(page, 'Bad');
  await expect(page.getByRole('textbox', { name: 'Beschreiben Sie es kurz' })).toHaveValue(
    'Unter der Spüle tropft es.',
  );
  await press(page, 'Weiter');
  await press(page, 'Absenden');
  await press(page, 'Trotzdem senden');
  await expectHeldWrite(page, 'open', 'send');
  expect((await inputs(page))[1]).toMatchObject({ topic: 'bad', answers: {} });
});

test('a link that opens nothing leads to the code, whose repeat is the same attempt', async ({ page }) => {
  await openLink(page, 'photo_link_invalid');
  await expect(heading(page, 'Dieser Link gilt nicht mehr')).toBeVisible();
  await press(page, 'Weiter');
  await expect(visibleText(page, 'Bitte geben Sie den Code ein.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Code' }).fill('ACDEFGHJ');
  await press(page, 'Weiter');
  await expectHeldWrite(page, 'open', 'redeem');
  await answerHeldWrite(page, 'unavailable');
  await expect(page.getByRole('alert')).toContainText('Der Code konnte nicht geprüft werden.');
  await press(page, 'Weiter');
  await expectHeldWrite(page, 'open', 'redeem', 'redeem');
  const [, first, repeat] = await inputs(page);
  expect(repeat).toEqual(first);
  await answerHeldWrite(page, null);
  // The link takes the code's place in the address, so a reload keeps the customer in.
  await expect(page).toHaveURL(/#fromCode$/);
  await expectHeldWrite(page, 'open', 'redeem', 'redeem', 'open');
  await answerHeldWrite(page, null);
  await expect(heading(page, 'Was ist bei Ihnen los?')).toBeVisible();
});

test('a page that could not load offers another try, and a limit names itself', async ({ page }) => {
  await openLink(page, 'too_many_for_link');
  await expect(visibleText(page, 'in einer Stunde 60-mal benutzt')).toBeVisible();
  await press(page, 'Erneut versuchen');
  await expectHeldWrite(page, 'open', 'open');
  await answerHeldWrite(page, 'sent');
  await expect(heading(page, 'Alles ist angekommen')).toBeVisible();
});
