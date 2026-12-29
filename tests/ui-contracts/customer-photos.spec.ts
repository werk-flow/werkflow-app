import { expect, test, type Locator, type Page } from '@playwright/test';
import type { PhotoVerdict } from '@/lib/photo-cases/photo-check';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { textInDom, visibleText } from '../golden/support/steps/shared';
import { appFonts } from './app-fonts';
import { choosePhoto, photoInput } from './customer-photo-steps';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

// The page behind a photo link (docs/features/automations.md): the gas warning never waits, every step can be passed
// without an answer, and nothing a customer typed is lost when a call fails.

// A pressed button stands 2 px lower and takes 100 ms to come back up, which a measurement of its place would catch.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const photoStep = (page: Page, photo: number) =>
  page.getByRole('heading', { level: 1, name: new RegExp(`^Foto ${photo} von `) });
const inputs = (page: Page) => page.evaluate(() => window.uiContractWrites.calls.map(({ input }) => input));

const OPENED = new Date('2026-12-25T10:00:00Z');
/** Presses „Trotzdem senden“ once the red line stood long enough to be read. */
async function sendAnyway(page: Page): Promise<void> {
  await page.clock.fastForward(1000);
  await press(page, 'Trotzdem senden');
}

/** Opens the page without a link, which asks for a code. */
async function open(page: Page, width = 375): Promise<void> {
  await page.setViewportSize({ width, height: 800 });
  await page.clock.install({ time: OPENED });
  await openContractFixture(page, 'customer-photos', {
    stylesheet: true,
    extraCss: appFonts(),
    heading: 'Geben Sie Ihren Code ein',
  });
}

/** Starts the next visit of a spec that compares several, without the draft, the link and the calls of the last one. */
async function visitAgain(page: Page): Promise<void> {
  const turn = (isVisiting: boolean) =>
    page.evaluate(
      (detail) => window.dispatchEvent(new CustomEvent('contract-photo-visit', { detail })),
      isVisiting,
    );
  await turn(false);
  await expect(page.getByRole('main')).toHaveCount(0);
  await page.evaluate(() => {
    window.sessionStorage.clear();
    window.history.replaceState(null, '', window.location.pathname);
    delete document.documentElement.dataset.heldChecks;
    window.uiContractWrites = { calls: [], answer: null };
  });
  await turn(true);
  await expect(heading(page, 'Geben Sie Ihren Code ein')).toBeVisible();
}

const DRAFT_KEY = 'werkflow:fotos:firstLink';
/** The last step without a gap. */
const CONTACT = { street: 'Musterweg 5', postalCode: '12345', city: 'Musterstadt', phone: '0170 5550109' };

/** Follows a link on the open page. With `draft` this tab holds an entry from before a reload. */
async function enterLink(page: Page, draft?: object): Promise<void> {
  await page.evaluate(
    ([key, kept]) => {
      if (kept) window.sessionStorage.setItem(key, kept);
      window.location.hash = 'firstLink';
    },
    [DRAFT_KEY, draft ? JSON.stringify(draft) : ''] as const,
  );
  await expectHeldWrite(page, 'open');
  await expect(visibleText(page, 'Riecht es nach Gas?')).toBeVisible();
}

/** The first screen while its link still opens. */
async function followLink(page: Page, width?: number, draft?: object): Promise<void> {
  await open(page, width);
  await enterLink(page, draft);
}

async function openLink(page: Page, answer: string | null, width?: number, draft?: object): Promise<void> {
  await followLink(page, width, draft);
  await answerHeldWrite(page, answer);
}

/** The place of an element on the page, as laid out: a button still springing back from a press has not moved. */
async function boxOf(locator: Locator) {
  await expect(locator).toBeVisible();
  return locator.evaluate((element) => {
    if (!(element instanceof HTMLElement)) throw new Error('The element has no layout box.');
    const box = { x: 0, y: 0, width: element.offsetWidth, height: element.offsetHeight };
    for (let at: Element | null = element; at instanceof HTMLElement; at = at.offsetParent) {
      box.x += at.offsetLeft;
      box.y += at.offsetTop;
    }
    return box;
  });
}

/** Passes the photos of a topic without taking one. */
async function skipPhotos(page: Page, count: number): Promise<void> {
  for (let photo = 1; photo <= count; photo += 1) {
    await expect(photoStep(page, photo)).toBeVisible();
    await page.getByRole('button', { name: /^(Ohne Foto weiter|Trotzdem weiter)$/ }).click();
  }
}

/** From the first screen to the first photo of a heating. */
async function passToPhotos(page: Page): Promise<void> {
  await press(page, 'Los geht’s');
  await press(page, 'Heizung');
  await expect(photoStep(page, 1)).toBeVisible();
}

async function openPhotos(page: Page, answer: string | null = null, width?: number): Promise<void> {
  await openLink(page, answer, width);
  await passToPhotos(page);
}

/** Chooses a photo and answers its upload with a failure. */
async function failPhoto(page: Page, error: string): Promise<void> {
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  await answerHeldWrite(page, error);
  await expect(page.getByRole('alert')).toBeVisible();
}

/** The buttons of the step from top to bottom, each with whether it is the filled one. */
const buttonsOf = (page: Page) =>
  page
    .getByRole('main')
    .getByRole('button')
    .evaluateAll((buttons) =>
      buttons.map((button) => [
        button.textContent,
        button.classList.contains('bg-primary') ? 'filled' : 'quiet',
      ]),
    );

async function openContact(page: Page): Promise<void> {
  await openLink(page, null);
  await press(page, 'Los geht’s');
  await press(page, 'Wasser oder Abfluss');
  await skipPhotos(page, 2);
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
  await sendAnyway(page);
  await expectHeldWrite(page, 'open', 'send');
  await answerHeldWrite(page, 'unavailable');
  await expect(visibleText(page, 'sind aber noch da.')).toBeVisible();
  await phone.fill('0170 5550110');
  await sendAnyway(page);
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
  await skipPhotos(page, 3);
  await press(page, 'Trotzdem weiter');
  await press(page, 'Absenden');
  await expect(visibleText(page, 'Straße fehlt.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Straße und Hausnummer' })).toBeFocused();
  await sendAnyway(page);
  await expectHeldWrite(page, 'open', 'send');
  expect((await inputs(page))[1]).toMatchObject({ topic: 'heizung', answers: {}, text: '', phone: '' });
});

test('another topic drops the answers of the first and keeps the own words', async ({ page }) => {
  await openContact(page);
  for (const step of [
    'Wasser oder Abfluss',
    'Foto 2 von 2: Umgebung',
    'Foto 1 von 2: Nasse Stelle',
    'Worum geht es?',
  ]) {
    await press(page, 'Zurück');
    await expect(heading(page, step)).toBeVisible();
  }
  await press(page, 'Bad');
  await skipPhotos(page, 2);
  await expect(page.getByRole('textbox', { name: 'Beschreiben Sie es kurz' })).toHaveValue(
    'Unter der Spüle tropft es.',
  );
  await press(page, 'Weiter');
  await press(page, 'Absenden');
  await sendAnyway(page);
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
  // A refused code is marked where it stands, until it changes.
  await answerHeldWrite(page, 'photo_link_invalid');
  const code = page.getByRole('textbox', { name: 'Code' });
  await expect(code).toBeFocused();
  await expect(code).toHaveAttribute('aria-invalid', 'true');
  await expect(code).toHaveAccessibleDescription(/^Dieser Code passt nicht\./);
  await code.fill('ACDEFGHK');
  await expect(code).not.toHaveAttribute('aria-invalid', 'true');
  await expect(textInDom(page, 'Dieser Code passt nicht.')).toHaveCount(0);
  await press(page, 'Weiter');
  await expectHeldWrite(page, 'open', 'redeem', 'redeem', 'redeem');
  await answerHeldWrite(page, null);
  // The link takes the code's place in the address, so a reload keeps the customer in.
  await expect(page).toHaveURL(/#fromCode$/);
  await expectHeldWrite(page, 'open', 'redeem', 'redeem', 'redeem', 'open');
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

test('a photo is shrunk on the phone and uploads while the customer goes on, and can be taken back', async ({
  page,
}) => {
  await openPhotos(page);
  await choosePhoto(page, 4000);
  await expect(visibleText(page, 'Wird übertragen.')).toBeVisible();
  await expectHeldWrite(page, 'open', 'storePhoto');
  expect((await inputs(page))[1]).toMatchObject({
    topic: 'heizung',
    slot: 'geraet',
    type: 'image/jpeg',
    width: 2560,
    height: 1280,
  });
  const next = page.getByRole('button', { name: 'Weiter', exact: true });
  await expect(page.getByRole('img', { name: 'Ihr Foto: Ganzes Gerät' })).toBeVisible();
  const place = await boxOf(next);
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Dieses Foto ist da.')).toBeVisible();
  expect(await boxOf(next)).toEqual(place);
  await next.click();
  await expect(photoStep(page, 2)).toBeVisible();
  await press(page, 'Zurück');
  await press(page, 'Foto entfernen');
  await expect(visibleText(page, 'Dieses Foto ist da.')).toBeHidden();
  await expectHeldWrite(page, 'open', 'storePhoto', 'removePhoto');
  await answerHeldWrite(page, null);
  await expect(
    page.getByRole('button', { name: 'Foto aufnehmen oder auswählen', exact: true }),
  ).toBeVisible();
});

test('a photo that did not arrive is sent again as the same one, by hand and when the connection returns', async ({
  page,
}) => {
  await openPhotos(page);
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  await answerHeldWrite(page, 'unavailable');
  await expect(page.getByRole('alert')).toContainText('Das Foto ist nicht angekommen');
  await press(page, 'Noch einmal übertragen');
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto');
  await answerHeldWrite(page, 'unavailable');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto', 'storePhoto');
  const [, first, ...repeats] = await inputs(page);
  expect(repeats).toEqual([first, first]);
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Dieses Foto ist da.')).toBeVisible();
});

test('a photo the server refused is not offered for another try, by hand or when the connection returns', async ({
  page,
}) => {
  await openPhotos(page);
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  await answerHeldWrite(page, 'photo_refused');
  await expect(page.getByRole('alert')).toContainText('Dieses Foto ist nicht vollständig angekommen,');
  await expect(page.getByRole('button', { name: 'Anderes Foto wählen', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Noch einmal übertragen', exact: true })).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await skipPhotos(page, 1);
  expect(await inputs(page)).toHaveLength(2);
});

test('a lost connection offers the same photo again first', async ({ page }) => {
  await openPhotos(page);
  await failPhoto(page, 'unavailable');
  expect(await buttonsOf(page)).toEqual([
    ['Noch einmal übertragen', 'filled'],
    ['Anderes Foto', 'quiet'],
    ['Foto entfernen', 'quiet'],
    ['Trotzdem weiter', 'quiet'],
    ['Zurück', 'quiet'],
  ]);
  await press(page, 'Foto entfernen');
  await expect(
    page.getByRole('button', { name: 'Foto aufnehmen oder auswählen', exact: true }),
  ).toBeVisible();
});

test('a photo no other try can help is replaced first', async ({ page }) => {
  await openPhotos(page);
  await failPhoto(page, 'photo_too_large');
  expect(await buttonsOf(page)).toEqual([
    ['Anderes Foto wählen', 'filled'],
    ['Foto entfernen', 'quiet'],
    ['Trotzdem weiter', 'quiet'],
    ['Zurück', 'quiet'],
  ]);
});

for (const [open, called] of [
  [null, true],
  ['without_phone', false],
] as const)
  test(`a limit of photos leads on, ${called ? 'or to the phone' : 'and names no call without a number'}`, async ({
    page,
  }) => {
    await openPhotos(page, open);
    await failPhoto(page, 'too_many_photos_for_case');
    await expect(page.getByRole('alert')).toContainText('in 24 Stunden 60 Versuche');
    expect(await buttonsOf(page)).toEqual([
      ['Trotzdem weiter', 'filled'],
      ['Foto entfernen', 'quiet'],
      ['Zurück', 'quiet'],
    ]);
    const call = page.getByRole('alert').getByRole('link', { name: 'Oder rufen Sie an.', exact: true });
    if (called) await expect(call).toHaveAttribute('href', 'tel:02215550100');
    else await expect(call).toHaveCount(0);
  });

type Box = Awaited<ReturnType<typeof boxOf>>;
/** The enabled buttons of the step by name, each with its place. */
async function pressable(page: Page): Promise<Map<string, Box>> {
  const buttons = await page.getByRole('main').getByRole('button', { disabled: false }).all();
  return new Map(
    await Promise.all(
      buttons.map(async (button) => [(await button.textContent()) ?? '', await boxOf(button)] as const),
    ),
  );
}
const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const width of [320, 375, 1280]) {
  test(`no button moves between a failure, another try and its failure at ${width} px`, async ({ page }) => {
    await openPhotos(page, null, width);
    await failPhoto(page, 'unavailable');
    const names = ['Noch einmal übertragen', 'Anderes Foto', 'Foto entfernen', 'Trotzdem weiter', 'Zurück'];
    const boxes = () =>
      Promise.all(names.map((name) => boxOf(page.getByRole('button', { name, exact: true }))));
    const first = await boxes();
    const [, another, remove] = first;
    if (!another || !remove) throw new Error('A button is missing.');
    if (width < 768) for (const { height } of first) expect(height).toBeGreaterThanOrEqual(44);
    expect(remove.y).toBe(another.y);
    expect(remove.x - another.x - another.width).toBeGreaterThanOrEqual(8);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const alert = page.getByRole('main').locator('[role="alert"]');
    const reason = await boxOf(alert);
    // Two lines of 20 px, also for the second reason.
    expect(reason.height).toBe(40);
    await press(page, 'Noch einmal übertragen');
    await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto');
    await expect(visibleText(page, 'Wird übertragen. Sie können weitergehen.')).toBeVisible();
    await expect(alert).toBeHidden();
    expect([...(await pressable(page)).keys()]).toEqual(['Trotzdem weiter', 'Zurück']);
    expect(await boxes()).toEqual(first);
    await answerHeldWrite(page, 'unavailable');
    await expect(alert).toContainText('Das Foto kam wieder nicht an');
    expect(await boxes()).toEqual(first);
    expect(await boxOf(alert)).toEqual(reason);
  });

  test(`no button moves from the start of an upload to its arrival at ${width} px`, async ({ page }) => {
    await openPhotos(page, null, width);
    await choosePhoto(page, 200);
    await expectHeldWrite(page, 'open', 'storePhoto');
    const remove = page.getByRole('button', { name: 'Foto entfernen', exact: true });
    await expect(remove).toBeDisabled();
    const names = ['Weiter', 'Anderes Foto', 'Foto entfernen', 'Zurück'];
    const boxes = () =>
      Promise.all(names.map((name) => boxOf(page.getByRole('button', { name, exact: true }))));
    const running = await boxes();
    await answerHeldWrite(page, null);
    await expect(remove).toBeEnabled();
    expect(await boxes()).toEqual(running);
  });

  // A tap that was meant for the button before must never take the photo back.
  for (const [again, end, answers] of [
    [false, 'an upload arrives or fails', [null, 'unavailable']],
    [false, 'an upload is refused', ['photo_refused', 'too_many_photos_for_link']],
    [true, 'another try arrives or fails', [null, 'unavailable']],
    [true, 'another try is refused', ['photo_refused', 'too_many_photos_for_link']],
  ] as const)
    test(`„Foto entfernen“ never stands where a button was when ${end} at ${width} px`, async ({ page }) => {
      await open(page, width);
      for (const answer of answers) {
        await enterLink(page);
        await answerHeldWrite(page, null);
        await passToPhotos(page);
        if (again) {
          await failPhoto(page, 'unavailable');
          await press(page, 'Noch einmal übertragen');
          await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto');
        } else {
          await choosePhoto(page, 200);
          await expectHeldWrite(page, 'open', 'storePhoto');
        }
        await expect(visibleText(page, 'Wird übertragen.')).toBeVisible();
        const before = await pressable(page);
        expect(before.has('Foto entfernen')).toBe(false);
        await answerHeldWrite(page, answer);
        const remove = page.getByRole('button', { name: 'Foto entfernen', exact: true });
        await expect(remove).toBeEnabled();
        const place = await boxOf(remove);
        for (const [name, box] of before)
          expect(overlap(place, box), `${name}, ${answer ?? 'arrived'}`).toBe(false);
        await visitAgain(page);
      }
    });
}

/** The ids of the photo calls in their order, each after its kind. */
const photoCalls = (page: Page) =>
  page.evaluate(() =>
    window.uiContractWrites.calls
      .filter(({ kind }) => kind.endsWith('Photo'))
      .map(({ kind, input }) => [
        kind,
        input && typeof input === 'object' && 'id' in input ? String(input.id) : '',
      ]),
  );

/** From the first photo of a heating to the last step, where the address stays empty. */
async function passToContact(page: Page): Promise<void> {
  for (let step = 1; step <= 4; step += 1)
    await page.getByRole('button', { name: /^(Ohne Foto weiter|Trotzdem weiter|Weiter)$/ }).click();
  await expect(heading(page, 'Wo sind Sie zu erreichen?')).toBeVisible();
}

test('„Trotzdem senden“ waits for a photo on its way and leaves only a photo behind that was named', async ({
  page,
}) => {
  await openPhotos(page);
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  await passToContact(page);
  await press(page, 'Absenden');
  await expect(visibleText(page, 'Straße fehlt.')).toBeVisible();
  await sendAnyway(page);
  await expect(page.getByRole('button', { name: 'Absenden', exact: true })).toHaveAttribute(
    'aria-busy',
    'true',
  );
  await expectHeldWrite(page, 'open', 'storePhoto');
  await answerHeldWrite(page, 'unavailable');
  await expect(visibleText(page, 'Das Foto „Ganzes Gerät“ ist nicht angekommen.')).toBeVisible();
  expect(await inputs(page)).toHaveLength(2);
  await sendAnyway(page);
  await expectHeldWrite(page, 'open', 'storePhoto', 'send');
});

test('nothing is sent while the server still holds a photo the customer took back', async ({ page }) => {
  await openPhotos(page);
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  await answerHeldWrite(page, null);
  await press(page, 'Foto entfernen');
  await expectHeldWrite(page, 'open', 'storePhoto', 'removePhoto');
  await answerHeldWrite(page, 'unavailable');
  // It stays away from the step, which says what is still open.
  await expect(visibleText(page, 'Das Foto ist noch nicht entfernt')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Foto aufnehmen oder auswählen', exact: true }),
  ).toBeVisible();
  await passToContact(page);
  await press(page, 'Absenden');
  await sendAnyway(page);
  await expectHeldWrite(page, 'open', 'storePhoto', 'removePhoto', 'removePhoto');
  await answerHeldWrite(page, 'unavailable');
  await expect(visibleText(page, 'Ihre Angaben konnten nicht gesendet werden')).toBeVisible();
  await sendAnyway(page);
  await expectHeldWrite(page, 'open', 'storePhoto', 'removePhoto', 'removePhoto', 'removePhoto');
  await answerHeldWrite(page, null);
  await expectHeldWrite(page, 'open', 'storePhoto', 'removePhoto', 'removePhoto', 'removePhoto', 'send');
});

test('the returning connection repeats the removal of a photo, never its upload', async ({ page }) => {
  await openPhotos(page);
  await failPhoto(page, 'unavailable');
  await press(page, 'Foto entfernen');
  await expectHeldWrite(page, 'open', 'storePhoto', 'removePhoto');
  await answerHeldWrite(page, 'unavailable');
  await expect(visibleText(page, 'Das Foto ist noch nicht entfernt')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expectHeldWrite(page, 'open', 'storePhoto', 'removePhoto', 'removePhoto');
  await answerHeldWrite(page, null);
  await expect(
    visibleText(
      page,
      'Bitte ohne Personen und ohne Papiere. Eine KI prüft gleich, ob alles zu erkennen ist.',
    ),
  ).toBeVisible();
});

test('a photo that was taken back is still removed after the one in its place failed', async ({ page }) => {
  await openPhotos(page);
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  await answerHeldWrite(page, null);
  await press(page, 'Foto entfernen');
  await expectHeldWrite(page, 'open', 'storePhoto', 'removePhoto');
  // The other photo waits for the removal, and comes before its repeat.
  await choosePhoto(page, 200);
  await expect(visibleText(page, 'Wird übertragen.')).toBeVisible();
  await expectHeldWrite(page, 'open', 'storePhoto', 'removePhoto');
  await answerHeldWrite(page, 'unavailable');
  await expectHeldWrite(page, 'open', 'storePhoto', 'removePhoto', 'storePhoto');
  await answerHeldWrite(page, 'unavailable');
  await expectHeldWrite(page, 'open', 'storePhoto', 'removePhoto', 'storePhoto', 'removePhoto');
  await answerHeldWrite(page, 'unavailable');
  await press(page, 'Foto entfernen');
  await expect.poll(async () => (await photoCalls(page)).length).toBe(5);
  await answerHeldWrite(page, null);
  await expect.poll(async () => (await photoCalls(page)).length).toBe(6);
  await answerHeldWrite(page, null);
  await expect(
    visibleText(
      page,
      'Bitte ohne Personen und ohne Papiere. Eine KI prüft gleich, ob alles zu erkennen ist.',
    ),
  ).toBeVisible();
  const calls = await photoCalls(page);
  const [first, second] = [calls[0]?.[1], calls[2]?.[1]];
  expect(first).not.toBe(second);
  expect(calls.slice(3)).toEqual([
    ['removePhoto', first],
    ['removePhoto', first],
    ['removePhoto', second],
  ]);
});

test('a picture chosen during another try is stored after the one before it, never before', async ({
  page,
}) => {
  await openPhotos(page);
  await failPhoto(page, 'unavailable');
  // The connection returns while the phone's dialog is open.
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto');
  await choosePhoto(page, 200);
  await expect(visibleText(page, 'Wird übertragen.')).toBeVisible();
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto');
  await answerHeldWrite(page, null);
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto', 'storePhoto');
  await expect(visibleText(page, 'Dieses Foto ist da.')).toBeHidden();
  await answerHeldWrite(page, null);
  await expect(visibleText(page, 'Dieses Foto ist da.')).toBeVisible();
  const [first, again, other] = (await photoCalls(page)).map(([, id]) => id);
  expect(again).toBe(first);
  expect(other).not.toBe(first);
});

test('a photo whose upload a reload interrupted is asked for again and named before sending', async ({
  page,
}) => {
  await openPhotos(page);
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  const [, upload] = await inputs(page);
  const { id } = z.object({ id: uuidSchema }).parse(upload);
  const kept = await page.evaluate(() => window.sessionStorage.getItem('werkflow:fotos:firstLink'));
  expect(JSON.parse(kept ?? '{}')).toMatchObject({
    unsettled: [{ id, topic: 'heizung', slot: 'geraet', wanted: true }],
  });
  await openLink(page, null);
  await expect(photoStep(page, 1)).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Dieses Foto ist nicht angekommen');
  await expect(page.getByRole('button', { name: 'Anderes Foto wählen', exact: true })).toBeVisible();
  await passToContact(page);
  await press(page, 'Absenden');
  await expect(visibleText(page, 'Das Foto „Ganzes Gerät“ ist nicht angekommen.')).toBeVisible();
});

test('a photo taken back stays away after a reload and is removed before anything is sent', async ({
  page,
}) => {
  await openLink(page, 'photo', 375, { step: 'photos', topic: 'heizung', ...CONTACT });
  await press(page, 'Foto entfernen');
  // The phone drops the page before the answer.
  await expectHeldWrite(page, 'open', 'removePhoto');
  await openLink(page, 'photo');
  await expect(visibleText(page, 'Das Foto ist noch nicht entfernt')).toBeVisible();
  await expect(visibleText(page, 'Dieses Foto ist da.')).toBeHidden();
  await passToContact(page);
  await press(page, 'Absenden');
  await expectHeldWrite(page, 'open', 'removePhoto');
  expect(await photoCalls(page)).toEqual([['removePhoto', 'kept']]);
  await answerHeldWrite(page, null);
  await expectHeldWrite(page, 'open', 'removePhoto', 'send');
});

/** Answers the upload of one photo while another one is held too. */
const answerPhoto = (page: Page, id: string, error: string | null) =>
  page.evaluate((detail) => window.dispatchEvent(new CustomEvent('contract-photo-answered', { detail })), {
    id,
    error,
  });

/** Leads to the last step while both photos of a leak upload, and gives back their ids. */
async function uploadTwo(page: Page, width = 375, contact: object = CONTACT): Promise<[string, string]> {
  await openLink(page, null, width, { step: 'photos', topic: 'wasser', ...contact });
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  await press(page, 'Weiter');
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto');
  await press(page, 'Weiter');
  await press(page, 'Trotzdem weiter');
  await expect(heading(page, 'Wo sind Sie zu erreichen?')).toBeVisible();
  const [first = '', second = ''] = (await photoCalls(page)).map(([, id]) => id);
  return [first, second];
}

test('„Absenden“ also waits for an upload that starts again while it waits', async ({ page }) => {
  const [first, second] = await uploadTwo(page);
  await press(page, 'Absenden');
  await answerPhoto(page, first, 'unavailable');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto', 'storePhoto');
  await answerPhoto(page, second, null);
  await expect(page.getByRole('button', { name: 'Absenden', exact: true })).toHaveAttribute(
    'aria-busy',
    'true',
  );
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto', 'storePhoto');
  await answerPhoto(page, first, null);
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto', 'storePhoto', 'send');
});

/** Every button of the last step with its place, from top to bottom. Two may have one name. */
const placesOf = async (page: Page) =>
  Promise.all(
    (await page.getByRole('main').getByRole('button').all()).map(
      async (button) => [await button.textContent(), await boxOf(button)] as const,
    ),
  );
const photoLine = (page: Page, title: string, words: string) =>
  visibleText(page, `Das Foto „${title}“ ${words}`);
const waitingLine = (page: Page) =>
  visibleText(page, 'Danach wird alles abgesendet. Bitte lassen Sie die Seite offen.');
const NOTHING_SENT = 'Es wurde noch nichts gesendet.';
const nothingSent = (page: Page, more = '') =>
  expect(page.getByRole('main').getByText(`${NOTHING_SENT}${more}`, { exact: true })).toBeVisible();
const STILL_WAITING = ' Bitte lassen Sie die Seite offen.';
const unlocked = (page: Page) =>
  expect(page.getByRole('button', { name: 'Zurück', exact: true })).toBeEnabled();
const [UPLOADING, ARRIVED, LOST] = ['wird noch übertragen.', 'ist jetzt da.', 'ist nicht angekommen.'];

for (const width of [375, 320]) {
  for (const [outcome, ...answers] of [
    ['arrive', null, null],
    ['are lost', 'unavailable', 'unavailable'],
    ['arrive or are lost', null, 'unavailable'],
  ] as const)
    test(`„Absenden“ says what it waits for, and no button moves when the photos ${outcome} at ${width} px`, async ({
      page,
    }) => {
      const ids = await uploadTwo(page, width);
      await press(page, 'Absenden');
      const titles = ['Nasse Stelle', 'Umgebung'] as const;
      for (const title of titles) await expect(photoLine(page, title, UPLOADING)).toBeVisible();
      await expect(waitingLine(page)).toBeVisible();
      const places = await placesOf(page);
      expect(places.map(([name]) => name)).toEqual([
        'Zum Foto',
        'Zum Foto',
        'Absenden',
        'Trotzdem senden',
        'Zurück',
      ]);
      for (const at of [0, 1] as const) {
        await answerPhoto(page, ids[at], answers[at]);
        await expect(photoLine(page, titles[at], answers[at] ? LOST : ARRIVED)).toBeVisible();
        expect(await placesOf(page)).toEqual(places);
        // The promise stays only while it is true.
        if (answers[at]) await nothingSent(page, at === 0 ? STILL_WAITING : '');
        else await expect(waitingLine(page)).toBeVisible();
      }
      const lost = answers.some(Boolean);
      if (!lost) {
        await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto', 'send');
        await answerHeldWrite(page, 'unavailable');
        await expect(page.getByRole('alert')).toContainText('konnten nicht gesendet werden');
      }
      await unlocked(page);
      await expect(waitingLine(page)).toHaveCount(0);
      if (lost) await nothingSent(page);
      expect(await placesOf(page)).toEqual(places);
      expect(await inputs(page)).toHaveLength(lost ? 3 : 4);
      if (!lost) return;
      await sendAnyway(page);
      await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto', 'send');
    });

  test(`a photo lost before or after „Trotzdem senden“ moves no button at ${width} px`, async ({ page }) => {
    const [first, second] = await uploadTwo(page, width, {});
    await press(page, 'Absenden');
    await expect(photoLine(page, 'Nasse Stelle', UPLOADING)).toBeVisible();
    await nothingSent(page);
    const before = await placesOf(page);
    await answerPhoto(page, first, 'unavailable');
    await expect(photoLine(page, 'Nasse Stelle', LOST)).toBeVisible();
    expect(await placesOf(page)).toEqual(before);
    // The first one was named, the second one is still waited for.
    await sendAnyway(page);
    await expect(waitingLine(page)).toBeVisible();
    const waiting = await placesOf(page);
    await answerPhoto(page, second, 'unavailable');
    await expect(photoLine(page, 'Umgebung', LOST)).toBeVisible();
    await unlocked(page);
    expect(await placesOf(page)).toEqual(waiting);
    expect(await inputs(page)).toHaveLength(3);
    await sendAnyway(page);
    await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto', 'send');
  });

  test(`a photo that is still removed is named, and no button moves at ${width} px`, async ({ page }) => {
    await openLink(page, 'photo', width, {
      step: 'contact',
      topic: 'heizung',
      ...CONTACT,
      unsettled: [{ id: 'kept', topic: 'heizung', slot: 'geraet', wanted: false }],
    });
    await press(page, 'Absenden');
    await expect(photoLine(page, 'Ganzes Gerät', 'wird noch entfernt.')).toBeVisible();
    await expect(waitingLine(page)).toBeVisible();
    const places = await placesOf(page);
    // Nothing to leave behind: without its removal nothing is sent.
    expect(places.map(([name]) => name)).toEqual(['Zum Foto', 'Absenden', 'Zurück']);
    await expectHeldWrite(page, 'open', 'removePhoto');
    await answerHeldWrite(page, 'unavailable');
    await expect(photoLine(page, 'Ganzes Gerät', 'ist noch nicht entfernt.')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('konnten nicht gesendet werden');
    await unlocked(page);
    expect(await placesOf(page)).toEqual(places);
    await press(page, 'Absenden');
    await expectHeldWrite(page, 'open', 'removePhoto', 'removePhoto');
    await answerHeldWrite(page, null);
    await expect(photoLine(page, 'Ganzes Gerät', 'ist entfernt.')).toBeVisible();
    await expectHeldWrite(page, 'open', 'removePhoto', 'removePhoto', 'send');
  });
}

/** The middle of „Trotzdem senden“ for a real finger, which also lands on a locked button. */
async function fingerOnSendAnyway(page: Page) {
  const box = await page.getByRole('button', { name: 'Trotzdem senden', exact: true }).boundingBox();
  if (!box) throw new Error('„Trotzdem senden“ is not on the page.');
  return [box.x + box.width / 2, box.y + box.height / 2] as const;
}

test('taps that go on while the buttons unlock leave no photo behind that was lost just now', async ({
  page,
}) => {
  const [first, second] = await uploadTwo(page);
  await page.clock.pauseAt(new Date('2026-12-25T11:00:00Z'));
  await press(page, 'Absenden');
  await expect(waitingLine(page)).toBeVisible();
  const finger = await fingerOnSendAnyway(page);
  await answerPhoto(page, first, null);
  await page.mouse.click(...finger);
  await answerPhoto(page, second, 'unavailable');
  await unlocked(page);
  const places = await placesOf(page);
  for (let tap = 1; tap <= 3; tap += 1) {
    await page.clock.runFor(120);
    await page.mouse.click(...finger);
  }
  expect(await placesOf(page)).toEqual(places);
  await nothingSent(page);
  expect(await inputs(page)).toHaveLength(3);
  await page.clock.runFor(1000);
  await page.mouse.click(...finger);
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto', 'send');
});

test('a photo lost before the last step is left behind only after its line stood there for a second', async ({
  page,
}) => {
  const lostEarlier = [
    // A reload interrupted the upload: the line is the only word about it.
    async () => {
      const unsettled = [{ id: 'interrupted', topic: 'wasser', slot: 'stelle', wanted: true }];
      await openLink(page, null, 375, { step: 'contact', topic: 'wasser', ...CONTACT, unsettled });
      return 1;
    },
    // It failed in its own step, long before.
    async () => {
      const [first, second] = await uploadTwo(page);
      await answerPhoto(page, second, null);
      await answerPhoto(page, first, 'unavailable');
      return 3;
    },
  ];
  for (const lose of lostEarlier) {
    const calls = await lose();
    await page.clock.pauseAt(new Date('2026-12-25T11:00:00Z'));
    await press(page, 'Absenden');
    await expect(photoLine(page, 'Nasse Stelle', LOST)).toBeVisible();
    await page.clock.runFor(200);
    await press(page, 'Trotzdem senden');
    await nothingSent(page);
    expect(await inputs(page)).toHaveLength(calls);
    // Another press keeps the line and its time.
    await page.clock.runFor(700);
    await press(page, 'Absenden');
    await page.clock.runFor(100);
    await press(page, 'Trotzdem senden');
    await expect.poll(async () => (await inputs(page)).length).toBe(calls + 1);
    await page.evaluate(() => window.sessionStorage.clear());
  }
});

test('the second tap of a double tap on „Absenden“ never lands on another button', async ({ page }) => {
  await openLink(page, null, 375, { step: 'contact', topic: 'wasser', ...CONTACT, street: '', phone: '' });
  const send = page.getByRole('button', { name: 'Absenden', exact: true });
  const doubleTap = async () => {
    await send.scrollIntoViewIfNeeded();
    const box = await send.boundingBox();
    if (!box) throw new Error('„Absenden“ is not on the page.');
    const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
    await page.mouse.click(...at);
    await page.mouse.click(...at);
  };
  // The first press names two gaps.
  await doubleTap();
  await expect(visibleText(page, 'Straße fehlt.')).toBeVisible();
  await expect(heading(page, 'Wo sind Sie zu erreichen?')).toBeVisible();
  expect(await inputs(page)).toHaveLength(1);
  // A sending failed, then a field gets a gap: the place of the reason stays.
  await page.getByRole('textbox', { name: 'Straße und Hausnummer' }).fill(CONTACT.street);
  const phone = page.getByRole('textbox', { name: 'Telefon' });
  await phone.fill(CONTACT.phone);
  await send.click();
  await expectHeldWrite(page, 'open', 'send');
  await answerHeldWrite(page, 'unavailable');
  await unlocked(page);
  await phone.fill('');
  const places = await placesOf(page);
  await doubleTap();
  await nothingSent(page);
  expect(await placesOf(page)).toEqual(places);
  await expect(heading(page, 'Wo sind Sie zu erreichen?')).toBeVisible();
  expect(await inputs(page)).toHaveLength(2);
});

test('a finger that was down before the line turned red leaves no photo behind', async ({ page }) => {
  const [first] = await uploadTwo(page, 375, {});
  await page.clock.pauseAt(new Date('2026-12-25T11:00:00Z'));
  await press(page, 'Absenden');
  await answerHeldWrite(page, null);
  await expect(photoLine(page, 'Umgebung', ARRIVED)).toBeVisible();
  await page.mouse.move(...(await fingerOnSendAnyway(page)));
  await page.mouse.down();
  await answerPhoto(page, first, 'unavailable');
  await expect(photoLine(page, 'Nasse Stelle', LOST)).toBeVisible();
  await page.mouse.up();
  await nothingSent(page);
  await unlocked(page);
  expect(await inputs(page)).toHaveLength(3);
});

test('a removal that fails while a photo uploads is named at once', async ({ page }) => {
  await openLink(page, 'photo', 375, {
    step: 'photos',
    topic: 'heizung',
    photo: 1,
    ...CONTACT,
    unsettled: [{ id: 'kept', topic: 'heizung', slot: 'geraet', wanted: false }],
  });
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  for (let step = 1; step <= 3; step += 1)
    await page.getByRole('button', { name: /^(Ohne Foto weiter|Trotzdem weiter|Weiter)$/ }).click();
  await press(page, 'Absenden');
  await expect(photoLine(page, 'Ganzes Gerät', 'wird noch entfernt.')).toBeVisible();
  await expectHeldWrite(page, 'open', 'storePhoto', 'removePhoto');
  const places = await placesOf(page);
  await answerHeldWrite(page, 'unavailable');
  await expect(photoLine(page, 'Ganzes Gerät', 'ist noch nicht entfernt.')).toBeVisible();
  await nothingSent(page, STILL_WAITING);
  await expect(page.getByRole('button', { name: 'Absenden', exact: true })).toBeDisabled();
  const [upload = ''] = (await photoCalls(page)).map(([, id]) => id);
  await answerPhoto(page, upload, null);
  await expect(page.getByRole('alert')).toContainText('konnten nicht gesendet werden');
  await unlocked(page);
  expect(await placesOf(page)).toEqual(places);
  expect(await inputs(page)).toHaveLength(3);
});

test('beside each other the buttons keep their places too, and a keyboard keeps its button', async ({
  page,
}) => {
  await openLink(page, null, 1280, { step: 'contact', topic: 'heizung', ...CONTACT });
  const send = page.getByRole('button', { name: 'Absenden', exact: true });
  const [before] = await placesOf(page);
  // The next Playwright call can miss a gap that opens one frame after the spinner appears.
  const firstFrame = await send.evaluateHandle((button) => {
    const tops: number[] = [];
    new MutationObserver((_, observer) => {
      tops.push(button.getBoundingClientRect().top);
      observer.disconnect();
    }).observe(button, { attributeFilter: ['aria-busy'] });
    return tops;
  });
  await send.focus();
  await page.keyboard.press('Enter');
  await expectHeldWrite(page, 'open', 'send');
  const places = await placesOf(page);
  expect(places[0]?.[1].width).toBe(before?.[1].width);
  await answerHeldWrite(page, 'unavailable');
  await unlocked(page);
  expect(await placesOf(page)).toEqual(places);
  expect(await firstFrame.jsonValue()).toEqual([
    await send.evaluate((button) => button.getBoundingClientRect().top),
  ]);
  await expect(send).toBeFocused();
});

test('sending without a photo on its way says so too, and its failure moves no button', async ({ page }) => {
  await openLink(page, null, 375, { step: 'contact', topic: 'heizung', ...CONTACT });
  await press(page, 'Absenden');
  await expect(visibleText(page, 'Ihre Angaben werden gesendet.')).toBeVisible();
  const places = await placesOf(page);
  await answerHeldWrite(page, 'unavailable');
  await expect(page.getByRole('alert')).toContainText('konnten nicht gesendet werden');
  await unlocked(page);
  expect(await placesOf(page)).toEqual(places);
});

test('of two named photos each line changes on its own, and every button keeps its place', async ({
  page,
}) => {
  const [first, second] = await uploadTwo(page);
  await answerPhoto(page, first, 'unavailable');
  await answerPhoto(page, second, 'unavailable');
  await press(page, 'Absenden');
  await expect(photoLine(page, 'Nasse Stelle', LOST)).toBeVisible();
  await expect(photoLine(page, 'Umgebung', LOST)).toBeVisible();
  const places = await placesOf(page);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto', 'storePhoto', 'storePhoto');
  await answerPhoto(page, first, null);
  const arrived = photoLine(page, 'Nasse Stelle', ARRIVED);
  await expect(arrived).toBeVisible();
  await expect(arrived.locator('svg')).toBeVisible();
  await expect(photoLine(page, 'Umgebung', UPLOADING)).toBeVisible();
  expect(await placesOf(page)).toEqual(places);
});

test('a screen reader hears the press once, then each result, and never the spinner', async ({ page }) => {
  const [first, second] = await uploadTwo(page);
  const form = page.getByRole('main').locator('form');
  // What a polite region announces: the text one change of the page adds, without what is hidden from it.
  const heard = await form.locator('[aria-live="polite"]').evaluateHandle((region) => {
    const announcements: string[] = [];
    const textOf = (node: Node): string => {
      if (node instanceof Element && node.ariaHidden === 'true') return '';
      if (node.parentElement?.closest('[aria-hidden="true"]')) return '';
      return node instanceof Text ? node.data : [...node.childNodes].map(textOf).filter(Boolean).join(' ');
    };
    new MutationObserver((changes) => {
      const text = changes
        .flatMap(({ type, target, addedNodes }) => (type === 'characterData' ? [target] : [...addedNodes]))
        .map(textOf)
        .filter(Boolean)
        .join(' ');
      if (text) announcements.push(text);
    }).observe(region, { childList: true, characterData: true, subtree: true });
    return announcements;
  });
  await press(page, 'Absenden');
  await expect(waitingLine(page)).toBeVisible();
  await answerPhoto(page, first, null);
  await expect(photoLine(page, 'Nasse Stelle', ARRIVED)).toBeVisible();
  await answerPhoto(page, second, 'unavailable');
  await unlocked(page);
  expect(await heard.jsonValue()).toEqual([
    'Das Foto „Nasse Stelle“ wird noch übertragen. Zum Foto Das Foto „Umgebung“ wird noch übertragen. Zum Foto Danach wird alles abgesendet. Bitte lassen Sie die Seite offen.',
    'Das Foto „Nasse Stelle“ ist jetzt da.',
    'Das Foto „Umgebung“ ist nicht angekommen. Es wurde noch nichts gesendet.',
  ]);
  await expect(form.getByRole('status')).toHaveCount(0);
  await expect(form.getByRole('alert')).toHaveCount(0);
});

test('the focus goes to the next main button when the pressed one is gone, and the page stays put', async ({
  page,
}) => {
  await openPhotos(page);
  await page.setViewportSize({ width: 375, height: 420 });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Foto aufnehmen oder auswählen').focus();
  const scrolled = await page.evaluate(() => window.scrollY);
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  await expect(button('Weiter')).toBeFocused();
  await answerHeldWrite(page, 'unavailable');
  await expect(button('Noch einmal übertragen')).toBeFocused();
  await page.keyboard.press('Enter');
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto');
  await answerHeldWrite(page, null);
  await expect(button('Weiter')).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  await button('Foto entfernen').focus();
  const lower = await page.evaluate(() => window.scrollY);
  await page.keyboard.press('Enter');
  await expect(button('Foto aufnehmen oder auswählen')).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(lower);
});

// The server keeps the first bytes it stored under an id, also while a removed photo waits for the purge.
test('every picture the customer takes has an id of its own, also for the same motif and after a removal', async ({
  page,
}) => {
  await openPhotos(page);
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  await answerHeldWrite(page, 'photo_refused');
  await expect(page.getByRole('alert')).toBeVisible();
  // Another picture in place of the refused one, and one more after that one was taken back.
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto');
  await answerHeldWrite(page, null);
  await press(page, 'Foto entfernen');
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto', 'removePhoto');
  await answerHeldWrite(page, null);
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto', 'storePhoto', 'removePhoto', 'storePhoto');
  const [, first, second, removed, third] = await inputs(page);
  const ids = z
    .array(z.object({ id: uuidSchema }))
    .parse([first, second, third])
    .map(({ id }) => id);
  expect(new Set(ids).size).toBe(3);
  expect(removed).toEqual({ id: ids[1] });
});

for (const [label, prepare] of [
  [
    'a file the browser cannot open',
    (page: Page) =>
      photoInput(page).setInputFiles({
        name: 'foto.heic',
        mimeType: 'image/heic',
        buffer: Buffer.from('kein Bild'),
      }),
  ],
  [
    'a photo too large for the memory of the phone',
    async (page: Page) => {
      // Such a phone draws nothing and reports no error.
      await page.evaluate(() => {
        CanvasRenderingContext2D.prototype.drawImage = () => undefined;
      });
      await choosePhoto(page, 200);
    },
  ],
] as const)
  test(`${label} is never uploaded, and the page asks for another one`, async ({ page }) => {
    await openPhotos(page);
    await prepare(page);
    await expect(page.getByRole('alert')).toContainText('Ihr Telefon kann dieses Foto hier nicht öffnen,');
    await expect(page.getByRole('button', { name: 'Anderes Foto wählen', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Noch einmal übertragen', exact: true })).toBeHidden();
    expect(await inputs(page)).toHaveLength(1);
    await skipPhotos(page, 1);
  });

test('„Absenden“ waits for a photo on its way, and names it once when it does not arrive', async ({
  page,
}) => {
  await openPhotos(page);
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  await press(page, 'Weiter');
  await press(page, 'Ohne Foto weiter');
  await press(page, 'Ohne Foto weiter');
  await press(page, 'Trotzdem weiter');
  await page.getByRole('textbox', { name: 'Straße und Hausnummer' }).fill('Musterweg 5');
  await page.getByRole('textbox', { name: 'Postleitzahl' }).fill('12345');
  await page.getByRole('textbox', { name: 'Ort', exact: true }).fill('Musterstadt');
  await page.getByRole('textbox', { name: 'Telefon' }).fill('0170 5550109');
  await press(page, 'Absenden');
  await expect(page.getByRole('button', { name: 'Absenden', exact: true })).toHaveAttribute(
    'aria-busy',
    'true',
  );
  await answerHeldWrite(page, 'unavailable');
  await expect(visibleText(page, 'Das Foto „Ganzes Gerät“ ist nicht angekommen.')).toBeVisible();
  expect(await inputs(page)).toHaveLength(2);
  await press(page, 'Zum Foto Ganzes Gerät');
  await expect(photoStep(page, 1)).toBeVisible();
  await skipPhotos(page, 3);
  await press(page, 'Trotzdem weiter');
  await press(page, 'Absenden');
  await sendAnyway(page);
  await expectHeldWrite(page, 'open', 'storePhoto', 'send');
});

test('after a reload the photos that arrived are ticked off', async ({ page }) => {
  await openPhotos(page, 'photo');
  await expect(visibleText(page, 'Dieses Foto ist da.')).toBeVisible();
  await press(page, 'Weiter');
  await expect(photoStep(page, 2)).toBeVisible();
});

// The customer may have gone back to the first screen, which keeps the entry.
for (const step of ['questions', 'start'])
  test(`a tab that still holds an entry at „${step}“ says so when everything had been sent elsewhere`, async ({
    page,
  }) => {
    await openLink(page, 'sent', undefined, { step, topic: 'bad' });
    await expect(
      visibleText(page, 'Haben Sie seitdem etwas geändert? Dann rufen Sie bitte an.'),
    ).toBeVisible();
    expect(await page.evaluate(() => window.sessionStorage.length)).toBe(0);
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
    await skipPhotos(page, 3);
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
    await skipPhotos(page, 3);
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

/** Lets every check from now on wait for `answerCheck`. */
const holdChecks = (page: Page) =>
  page.evaluate(() => {
    document.documentElement.dataset.heldChecks = '';
  });
/** Answers the check of the photo with this id, which must have been asked for. */
async function answerCheck(page: Page, id: string, verdict: PhotoVerdict): Promise<void> {
  const unheard = await page.evaluate(
    (detail) => window.dispatchEvent(new CustomEvent('contract-photo-checked', { detail, cancelable: true })),
    { id, verdict },
  );
  expect(unheard, `a check of ${id}`).toBe(false);
}
const RUNNING_CHECK = 'Dieses Foto ist da und wird noch geprüft.';
const BLURRED = 'Das Foto ist da, aber unscharf. Geht es noch einmal, mit ruhiger Hand?';

/** Stores a photo on the open step and gives back its id once its check runs. */
async function storeForCheck(page: Page): Promise<string> {
  const before = (await photoCalls(page)).length;
  await choosePhoto(page, 200);
  await expect.poll(async () => (await photoCalls(page)).length).toBeGreaterThan(before);
  const [, id = ''] = (await photoCalls(page)).findLast(([kind]) => kind === 'storePhoto') ?? [];
  await answerPhoto(page, id, null);
  await expect(visibleText(page, 'Dieses Foto ist da')).toBeVisible();
  return id;
}

/** Follows a link to the step of the type plate, whose request is the longest, with every check held. */
async function enterPlate(page: Page): Promise<void> {
  await enterLink(page, { step: 'photos', topic: 'heizung', photo: 1, ...CONTACT });
  await answerHeldWrite(page, null);
  await expect(photoStep(page, 2)).toBeVisible();
  await holdChecks(page);
}

async function openPlate(page: Page): Promise<void> {
  await open(page);
  await enterPlate(page);
}

const CHECK_ANSWERS: [string, [PhotoVerdict | null, string][]][] = [
  [
    'that asks for nothing',
    [
      ['lesbar', 'Dieses Foto ist da und gut zu erkennen.'],
      [null, 'Dieses Foto ist da.'],
    ],
  ],
  ['about focus', [['unscharf', BLURRED]]],
  [
    'about light',
    [
      ['zu_dunkel', 'Das Foto ist da, aber zu dunkel. Geht es noch einmal, mit mehr Licht?'],
      ['spiegelt', 'Das Foto ist da, aber es spiegelt. Geht es noch einmal, etwas von der Seite?'],
    ],
  ],
  [
    'about what is in the picture',
    [
      [
        'abgeschnitten',
        'Das Foto ist da, aber etwas ist abgeschnitten. Geht es noch einmal, mit mehr Abstand?',
      ],
      [
        'nicht_zu_sehen',
        'Das Foto ist da, aber das Typenschild ist nicht zu sehen. Finden Sie es nicht, gehen Sie einfach weiter.',
      ],
    ],
  ],
];

for (const width of [320, 375, 1280])
  for (const [kind, answers] of CHECK_ANSWERS)
    test(`the answer of a check ${kind} changes one sentence and no button at ${width} px`, async ({
      page,
    }) => {
      await open(page, width);
      for (const [verdict, sentence] of answers) {
        await enterPlate(page);
        const id = await storeForCheck(page);
        await expect(visibleText(page, RUNNING_CHECK)).toBeVisible();
        const buttons = await buttonsOf(page);
        expect(buttons).toEqual([
          ['Weiter', 'filled'],
          ['Anderes Foto', 'quiet'],
          ['Foto entfernen', 'quiet'],
          ['Zurück', 'quiet'],
        ]);
        const places = await placesOf(page);
        await answerCheck(page, id, verdict);
        const words = page.getByRole('status').filter({ hasText: sentence });
        await expect(words).toBeVisible();
        await expect(words).toHaveText(sentence);
        expect(await buttonsOf(page), String(verdict)).toEqual(buttons);
        expect(await placesOf(page), String(verdict)).toEqual(places);
        // The sentence stands whole above the first button, and nobody is led to open the device.
        const [box, first] = [await boxOf(words), places[0]?.[1]];
        expect(box.y + box.height).toBeLessThanOrEqual(first?.y ?? 0);
        await expect(visibleText(page, 'Bitte öffnen Sie nichts.')).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await visitAgain(page);
      }
    });

test('one spinner runs from the upload through the check', async ({ page }) => {
  await openPlate(page);
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  await expect(visibleText(page, 'Wird übertragen.')).toBeVisible();
  const spinner = page.getByRole('status').locator('[data-slot="spinner"]');
  // A second spinner would leave its place empty for its first second.
  await spinner.evaluate((icon) => icon.setAttribute('data-first', ''));
  await answerHeldWrite(page, null);
  await expect(visibleText(page, RUNNING_CHECK)).toBeVisible();
  await expect(spinner).toHaveAttribute('data-first', '');
});

test('a press that began before the answer still goes on and opens no camera', async ({ page }) => {
  await openPlate(page);
  const id = await storeForCheck(page);
  let choosers = 0;
  page.on('filechooser', () => (choosers += 1));
  await page.getByRole('button', { name: 'Weiter', exact: true }).hover();
  await page.mouse.down();
  await answerCheck(page, id, 'unscharf');
  await expect(visibleText(page, BLURRED)).toBeVisible();
  await page.mouse.up();
  await expect(photoStep(page, 3)).toBeVisible();
  expect(choosers).toBe(0);
});

test('a better photo is asked for once, and the second one is taken as it is', async ({ page }) => {
  await openPlate(page);
  await answerCheck(page, await storeForCheck(page), 'unscharf');
  await expect(visibleText(page, BLURRED)).toBeVisible();
  const second = await storeForCheck(page);
  await expect(visibleText(page, 'Dieses Foto ist da.')).toBeVisible();
  await answerCheck(page, second, 'unscharf');
  await expect(visibleText(page, 'Dieses Foto ist da.')).toBeVisible();
  await expect(visibleText(page, BLURRED)).toBeHidden();
});

test('the late answer to a replaced or removed photo shows on no step', async ({ page }) => {
  await openPlate(page);
  const first = await storeForCheck(page);
  const second = await storeForCheck(page);
  await answerCheck(page, first, 'unscharf');
  await expect(visibleText(page, RUNNING_CHECK)).toBeVisible();
  await press(page, 'Foto entfernen');
  await answerCheck(page, second, 'unscharf');
  await expect(visibleText(page, 'Bitte ohne Personen und ohne Papiere.')).toBeVisible();
  await press(page, 'Ohne Foto weiter');
  await press(page, 'Ohne Foto weiter');
  await press(page, 'Trotzdem weiter');
  await expect(heading(page, 'Wo sind Sie zu erreichen?')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Zum Foto/ })).toHaveCount(0);
});

/** From the step of the type plate to the last one, without another photo. */
async function passPlate(page: Page): Promise<void> {
  await press(page, 'Weiter');
  await press(page, 'Ohne Foto weiter');
  await press(page, 'Trotzdem weiter');
  await expect(heading(page, 'Wo sind Sie zu erreichen?')).toBeVisible();
}

for (const width of [375, 1280])
  test(`the last step names a photo to take again only when it opens at ${width} px`, async ({ page }) => {
    await open(page, width);
    await enterPlate(page);
    const id = await storeForCheck(page);
    await passPlate(page);
    // Too late for this visit of the step: nothing may appear under a finger, and the sending waits for no check.
    const places = await placesOf(page);
    await answerCheck(page, id, 'nicht_zu_sehen');
    await page.clock.runFor(1000);
    expect(await placesOf(page)).toEqual(places);
    await press(page, 'Zurück');
    await press(page, 'Trotzdem weiter');
    // Below its sentence at every width, so a short and a long one look the same.
    const words = await boxOf(visibleText(page, 'Das Typenschild ist auf dem Foto nicht zu sehen.'));
    const way = await boxOf(page.getByRole('button', { name: 'Zum Foto Typenschild', exact: true }));
    expect([way.x, way.y]).toEqual([words.x, words.y + words.height + 8]);
    // The answer is old, but its request stands on the step only once that opens: who goes on at once has not read it.
    await page.clock.pauseAt(new Date('2026-12-25T11:00:00Z'));
    await press(page, 'Zum Foto Typenschild');
    await expect(photoStep(page, 2)).toBeVisible();
    await passPlate(page);
    await page.clock.resume();
    await press(page, 'Zum Foto Typenschild');
    await expect(photoStep(page, 2)).toBeVisible();
    // Who saw the request there and goes on is not asked again.
    await page.clock.runFor(1000);
    await passPlate(page);
    await expect(page.getByRole('button', { name: /^Zum Foto/ })).toHaveCount(0);
    await press(page, 'Absenden');
    await expectHeldWrite(page, 'open', 'storePhoto', 'send');
  });

test('a photo that is still checked holds no sending back', async ({ page }) => {
  await openPlate(page);
  await storeForCheck(page);
  await passPlate(page);
  await press(page, 'Absenden');
  await expectHeldWrite(page, 'open', 'storePhoto', 'send');
});
