import { expect, test, type Locator, type Page } from '@playwright/test';
import { visibleText } from '../golden/support/steps/shared';
import { appFonts } from './app-fonts';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The page behind a photo link (docs/features/automations.md): the gas warning never waits, every step can be passed
// without an answer, and nothing a customer typed is lost when a call fails.

// A pressed button stands 2 px lower and takes 100 ms to come back up, which a measurement of its place would catch.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const inputs = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.map(({ input }) => input));

/** Opens the page without a link, which asks for a code. */
async function open(page: Page, width = 375): Promise<void> {
  await page.setViewportSize({ width, height: 800 });
  await openContractFixture(page, 'customer-photos', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Geben Sie Ihren Code ein',
  });
}

/** The first screen while its link still opens. */
async function followLink(page: Page, width?: number): Promise<void> {
  await open(page, width);
  await page.evaluate(() => {
    window.location.hash = 'firstLink';
  });
  await expectHeldWrite(page, 'open');
  await expect(visibleText(page, 'Riecht es nach Gas?')).toBeVisible();
}

async function openLink(page: Page, answer: string | null, width?: number): Promise<void> {
  await followLink(page, width);
  await answerHeldWrite(page, answer);
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('The element is not on the screen.');
  return box;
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
  await expect(page.getByRole('main')).not.toContainText('schon angekommen');
});

test('a sending after a lost answer says that a later change did not arrive', async ({ page }) => {
  await openContact(page);
  const phone = page.getByRole('textbox', { name: 'Telefon' });
  await phone.fill('0170 5550109');
  await press(page, 'Absenden');
  await press(page, 'Trotzdem senden');
  await expectHeldWrite(page, 'open', 'send');
  await answerHeldWrite(page, 'unavailable');
  await expect(visibleText(page, 'sind aber noch da.')).toBeVisible();
  await phone.fill('0170 5550110');
  await press(page, 'Trotzdem senden');
  await expectHeldWrite(page, 'open', 'send', 'send');
  await answerHeldWrite(page, 'sent');
  await expect(heading(page, 'Alles ist angekommen')).toBeVisible();
  await expect(visibleText(page, 'Haben Sie seitdem etwas geändert? Dann rufen Sie bitte an.')).toBeVisible();
  await expect(page.getByRole('link', { name: '0221 5550100' })).toBeVisible();
});

test('a number or postal code that cannot be right is named in the words of this page', async ({ page }) => {
  await openContact(page);
  const postalCode = page.getByRole('textbox', { name: 'Postleitzahl' });
  const phone = page.getByRole('textbox', { name: 'Telefon' });
  await postalCode.fill('123');
  await phone.fill('0170');
  // The press lands although it leaves a field whose sentence would push the button down.
  await press(page, 'Absenden');
  await expect(visibleText(page, 'Straße fehlt.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Straße und Hausnummer' }).fill('Musterweg 5');
  await phone.focus();
  await phone.blur();
  const sentences = ['Bitte fünf Ziffern.', 'Telefonnummer ist zu kurz.'];
  const inOneLine = async () => {
    for (const sentence of sentences)
      expect((await boxOf(visibleText(page, sentence))).height, sentence).toBeLessThan(24);
    await expect(page.getByRole('main')).not.toContainText(/Prüf |noch mal/);
  };
  await inOneLine();
  await press(page, 'Absenden');
  await inOneLine();
  await postalCode.fill('12345');
  await expect(page.getByRole('main')).not.toContainText('Bitte fünf Ziffern.');
});

test('every step can be passed without an answer', async ({ page }) => {
  await openLink(page, null);
  await press(page, 'Los geht’s');
  await press(page, 'Heizung');
  await press(page, 'Trotzdem weiter');
  await press(page, 'Absenden');
  await expect(visibleText(page, 'Straße fehlt.')).toBeVisible();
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

for (const width of [375, 1280]) {
  test(`nothing moves at ${width} px once the link has opened`, async ({ page }) => {
    await followLink(page, width);
    const foot = page.getByRole('main').locator('footer');
    const begin = await boxOf(
      page.getByRole('main').locator('[data-slot="skeleton"]').filter({ hasText: 'Los geht’s' }),
    );
    const footBox = await boxOf(foot);
    await answerHeldWrite(page, null);
    expect(await boxOf(page.getByRole('button', { name: 'Los geht’s', exact: true }))).toEqual(begin);
    expect(await boxOf(foot)).toEqual(footBox);
  });

  test(`the choices of a question stand ${width === 375 ? 'one per row' : 'in one row'} at ${width} px`, async ({
    page,
  }) => {
    await openLink(page, null, width);
    await press(page, 'Los geht’s');
    await press(page, 'Heizung');
    for (const question of ['Was geht nicht?', 'Seit wann ist das so?', 'Zeigt das Gerät eine Meldung an?']) {
      const group = page.getByRole('radiogroup', { name: question, exact: true });
      const column = await boxOf(group);
      const choices = await Promise.all((await group.locator('label').all()).map(boxOf));
      expect(choices).toHaveLength(3);
      const rows = new Set(choices.map(({ y }) => Math.round(y)));
      expect(rows.size, question).toBe(width === 375 ? 3 : 1);
      if (width !== 375) continue;
      for (const { width: wide, height } of choices) {
        expect(height).toBeGreaterThanOrEqual(44);
        expect(wide).toBeGreaterThanOrEqual(column.width);
      }
    }
  });

  test(`the buttons that end a step stand equally far apart at ${width} px`, async ({ page }) => {
    await openLink(page, null, width);
    await press(page, 'Los geht’s');
    await press(page, 'Heizung');
    const gapsBetween = async (...names: string[]) => {
      const boxes = await Promise.all(
        names.map((name) => boxOf(page.getByRole('button', { name, exact: true }))),
      );
      return boxes
        .slice(1)
        .map((box, index) =>
          width === 375
            ? box.y - (boxes[index]?.y ?? 0) - (boxes[index]?.height ?? 0)
            : box.x - (boxes[index]?.x ?? 0) - (boxes[index]?.width ?? 0),
        )
        .map(Math.round);
    };
    expect(await gapsBetween('Trotzdem weiter', 'Zurück')).toEqual([8]);
    await press(page, 'Trotzdem weiter');
    await press(page, 'Absenden');
    expect(await gapsBetween('Absenden', 'Trotzdem senden', 'Zurück')).toEqual([8, 8]);
    // Every gap is named in one line, so the two fields beside each other stay level.
    const heights = await Promise.all(
      ['Straße', 'Postleitzahl', 'Ort', 'Telefonnummer'].map((field) =>
        boxOf(visibleText(page, `${field} fehlt.`)),
      ),
    );
    expect(new Set(heights.map(({ height }) => Math.round(height))).size).toBe(1);
  });
}
