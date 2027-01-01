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

async function openPhotos(page: Page, answer: string | null = null): Promise<void> {
  await openLink(page, answer);
  await passToPhotos(page);
}

/** Chooses a photo and answers its upload with a failure. */
async function failPhoto(page: Page, error: string): Promise<void> {
  await choosePhoto(page, 200);
  await expectHeldWrite(page, 'open', 'storePhoto');
  await answerHeldWrite(page, error);
  await expect(page.getByRole('alert')).toBeVisible();
}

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
  for (const sentence of sentences) await expect(visibleText(page, sentence)).toBeVisible();
  await press(page, 'Absenden');
  for (const sentence of sentences) await expect(visibleText(page, sentence)).toBeVisible();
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
  // The whole entry: an object matcher would accept an answer left over from the first topic.
  expect((await inputs(page))[1]).toEqual({
    token: 'firstLink',
    topic: 'bad',
    answers: {},
    text: 'Unter der Spüle tropft es.',
    street: '',
    postalCode: '',
    city: '',
    phone: '',
  });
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

test('no button moves between a failure, another try and its failure at 375 px', async ({ page }) => {
  await openPhotos(page);
  await failPhoto(page, 'unavailable');
  const names = ['Noch einmal übertragen', 'Anderes Foto', 'Foto entfernen', 'Trotzdem weiter', 'Zurück'];
  const boxes = () =>
    Promise.all(names.map((name) => boxOf(page.getByRole('button', { name, exact: true }))));
  const first = await boxes();
  for (const { height } of first) expect(height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  const alert = page.getByRole('main').locator('[role="alert"]');
  const reason = await boxOf(alert);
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

for (const width of [320, 375, 1280]) {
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
async function uploadTwo(page: Page, contact: object = CONTACT): Promise<[string, string]> {
  await openLink(page, null, 375, { step: 'photos', topic: 'wasser', ...contact });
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

for (const [outcome, ...answers] of [
  ['arrive', null, null],
  ['arrive or are lost', null, 'unavailable'],
] as const)
  test(`„Absenden“ says what it waits for, and no button moves when the photos ${outcome} at 375 px`, async ({
    page,
  }) => {
    const ids = await uploadTwo(page);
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

test('a photo lost before or after „Trotzdem senden“ moves no button at 375 px', async ({ page }) => {
  const [first, second] = await uploadTwo(page, {});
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
  // After a failed sending, the line of a lost photo still leads to that photo.
  await answerHeldWrite(page, 'unavailable');
  await unlocked(page);
  await press(page, 'Zum Foto Nasse Stelle');
  await expect(photoStep(page, 1)).toBeVisible();
});

for (const width of [375, 320]) {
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

test('a keyboard keeps „Absenden“ after a failed sending', async ({ page }) => {
  await openLink(page, null, 1280, { step: 'contact', topic: 'heizung', ...CONTACT });
  const send = page.getByRole('button', { name: 'Absenden', exact: true });
  await send.focus();
  await page.keyboard.press('Enter');
  await expectHeldWrite(page, 'open', 'send');
  await answerHeldWrite(page, 'unavailable');
  await unlocked(page);
  await expect(send).toBeFocused();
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
  // The same bytes would be refused again: the page leads to the phone's dialog, not to another try.
  let choosers = 0;
  page.on('filechooser', () => (choosers += 1));
  await expect(page.getByRole('button', { name: 'Noch einmal übertragen', exact: true })).toHaveCount(0);
  await press(page, 'Anderes Foto wählen');
  await expect.poll(() => choosers).toBe(1);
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

test('after a reload the photos that arrived are ticked off', async ({ page }) => {
  await openPhotos(page, 'photo');
  await expect(visibleText(page, 'Dieses Foto ist da.')).toBeVisible();
  await press(page, 'Weiter');
  await expect(photoStep(page, 2)).toBeVisible();
});

// The customer may have gone back to the first screen, which keeps the entry.
test('a tab that still holds an entry at „start“ says so when everything had been sent elsewhere', async ({
  page,
}) => {
  await openLink(page, 'sent', undefined, { step: 'start', topic: 'bad' });
  await expect(visibleText(page, 'Haben Sie seitdem etwas geändert? Dann rufen Sie bitte an.')).toBeVisible();
  expect(await page.evaluate(() => window.sessionStorage.length)).toBe(0);
});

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

test('the last step names a photo to take again only when it opens at 375 px', async ({ page }) => {
  await openPlate(page);
  const id = await storeForCheck(page);
  await passPlate(page);
  // Too late for this visit of the step: nothing may appear under a finger, and the sending waits for no check.
  const places = await placesOf(page);
  await answerCheck(page, id, 'nicht_zu_sehen');
  await page.clock.runFor(1000);
  expect(await placesOf(page)).toEqual(places);
  await press(page, 'Zurück');
  await press(page, 'Trotzdem weiter');
  await expect(visibleText(page, 'Das Typenschild ist auf dem Foto nicht zu sehen.')).toBeVisible();
  // The answer is old, but its request stands on the step only once that opens: who goes on at once has not read it.
  await page.clock.pauseAt(new Date('2026-12-25T11:00:00Z'));
  await press(page, 'Zum Foto Typenschild');
  await expect(photoStep(page, 2)).toBeVisible();
  await passPlate(page);
  await page.clock.resume();
  await press(page, 'Zum Foto Typenschild');
  await expect(photoStep(page, 2)).toBeVisible();
  // A plate nobody can reach must not keep the customer searching or opening the device.
  const advice = page.getByRole('main').getByRole('status');
  await expect(advice).toHaveText(
    'Das Foto ist da, aber das Typenschild ist nicht zu sehen. Finden Sie es nicht, gehen Sie einfach weiter.',
  );
  // The advice stands there in full: it does not run past the screen, and no box of its own cuts it off.
  await advice.scrollIntoViewIfNeeded();
  await expect(advice).toBeInViewport({ ratio: 1 });
  expect(
    await advice.evaluate(
      (status) =>
        [status, ...status.querySelectorAll('span, div')].filter(
          (box) =>
            getComputedStyle(box).overflow !== 'visible' &&
            (box.scrollWidth > box.clientWidth || box.scrollHeight > box.clientHeight),
        ).length,
    ),
  ).toBe(0);
  // Nor does „Weiter“ cover its last line, as it would below a box of a fixed height.
  const next = await page.getByRole('button', { name: 'Weiter', exact: true }).boundingBox();
  const lastLineEnd = await advice.evaluate((status) => {
    const text = document.createRange();
    text.selectNodeContents(status);
    return text.getBoundingClientRect().bottom;
  });
  expect(lastLineEnd).toBeLessThanOrEqual(next?.y ?? 0);
  // Who saw the request there and goes on is not asked again.
  await page.clock.runFor(1000);
  await passPlate(page);
  await expect(page.getByRole('button', { name: /^Zum Foto/ })).toHaveCount(0);
  await press(page, 'Absenden');
  await expectHeldWrite(page, 'open', 'storePhoto', 'send');
});
