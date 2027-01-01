import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import { openPage } from '../streamed-content';
import { documentTableRows } from './documents';
import { visibleText } from './shared';

// The page behind a photo link, as the office's customer uses it on a phone without an account.

const press = (page: Page, name: string): Promise<void> =>
  page.getByRole('button', { name, exact: true }).click();

export const customerStep = (page: Page, title: string): Locator =>
  page.getByRole('heading', { level: 1, name: title, exact: true });

export const customerWords = (page: Page): Locator =>
  page.getByRole('textbox', { name: 'Beschreiben Sie es kurz' });

export const customerAnswer = (page: Page, answer: string): Locator =>
  page.getByRole('radio', { name: answer, exact: true });

/** What a customer does on a phone of their own, without any session. */
export async function onCustomerPhone(
  browser: Browser,
  baseURL: string | undefined,
  act: (page: Page) => Promise<void>,
): Promise<void> {
  const context = await browser.newContext({
    ...(baseURL ? { baseURL } : {}),
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    viewport: { width: 375, height: 800 },
    hasTouch: true,
    isMobile: true,
  });
  try {
    await act(await openPage(context));
  } finally {
    await context.close();
  }
}

const customerPhoto = (page: Page, photo: number): Locator =>
  page.getByRole('heading', { level: 1, name: new RegExp(`^Foto ${photo} von `) });

/** Opens the link and chooses the topic, which leads to its first photo. */
export async function openCustomerPhotos(page: Page, address: string, topic: string): Promise<void> {
  await page.goto(address);
  await press(page, 'Los geht’s');
  await expect(customerStep(page, 'Worum geht es?')).toBeVisible();
  await press(page, topic);
  await expect(customerPhoto(page, 1)).toBeVisible();
}

/** Hands over a drawn picture, as the phone's own dialog does with a photo. */
export async function takeCustomerPhoto(page: Page): Promise<void> {
  const address = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 900;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('The browser draws nothing.');
    context.fillStyle = 'lightgray';
    context.fillRect(0, 0, 1200, 900);
    context.strokeRect(400, 150, 400, 500);
    return canvas.toDataURL('image/png');
  });
  await page
    .getByRole('main')
    .getByTestId('customer-photo-input')
    .setInputFiles({
      name: 'foto.png',
      mimeType: 'image/png',
      buffer: Buffer.from(address.split(',')[1] ?? '', 'base64'),
    });
}

/** The photo is stored and its check has answered: a drawn picture is readable (lib/ai/extract/customer-photo-replay.ts). */
export const arrivedPhoto = (page: Page): Locator =>
  visibleText(page, 'Dieses Foto ist da und gut zu erkennen.');

/** A photo that arrived before a reload: the page forgets what its check said. */
export const keptPhoto = (page: Page): Locator => visibleText(page, 'Dieses Foto ist da.');

/** Goes on from the first photo to the questions; every photo may be left out. */
export async function passCustomerPhotos(page: Page, topic: string, count: number): Promise<void> {
  for (let photo = 1; photo <= count; photo += 1) {
    await expect(customerPhoto(page, photo)).toBeVisible();
    await page.getByRole('button', { name: /^(Ohne Foto weiter|Weiter)$/ }).click();
  }
  await expect(customerStep(page, topic)).toBeVisible();
}

/** Opens the link and passes every step before the questions, without a photo. */
export async function openCustomerQuestions(page: Page, address: string): Promise<void> {
  await openCustomerPhotos(page, address, 'Heizung');
  await passCustomerPhotos(page, 'Heizung', 3);
}

export async function openCustomerContact(page: Page): Promise<void> {
  await press(page, 'Weiter');
  await expect(customerStep(page, 'Wo sind Sie zu erreichen?')).toBeVisible();
}

const CONTACT = { street: 'Musterweg 5', postalCode: '12345', city: 'Musterstadt', phone: '0170 5550109' };

export async function fillCustomerContact(page: Page, contact = CONTACT): Promise<void> {
  await page.getByRole('textbox', { name: 'Straße und Hausnummer' }).fill(contact.street);
  await page.getByRole('textbox', { name: 'Postleitzahl' }).fill(contact.postalCode);
  await page.getByRole('textbox', { name: 'Ort', exact: true }).fill(contact.city);
  await page.getByRole('textbox', { name: 'Telefon' }).fill(contact.phone);
}

/** What the customer sends for a further request, on its one page. */
export async function answerFurtherRequest(page: Page, wanted: string, words: string): Promise<void> {
  await expect(customerStep(page, 'Es fehlt noch etwas')).toBeVisible();
  await expect(visibleText(page, wanted)).toBeVisible();
  await takeCustomerPhoto(page);
  await expect(visibleText(page, 'Foto 1 ist da.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Möchten Sie etwas dazu schreiben?' }).fill(words);
  await sendCustomerEntry(page);
  await expect(customerStep(page, 'Alles ist angekommen')).toBeVisible();
}

export const sendCustomerEntry = (page: Page): Promise<void> => press(page, 'Absenden');

export async function redeemCustomerCode(page: Page, code: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Code' }).fill(code);
  await press(page, 'Weiter');
}

export const refusedCustomerCode = (page: Page): Locator => visibleText(page, 'Dieser Code passt nicht.');

/** The library's row of a photo names the customer as the one who uploaded it. */
export const expectPhotoFromCustomer = (page: Page, photo: string): Promise<void> =>
  expect(documentTableRows(page, photo)).toContainText('Vom Kunden');

/** What the office reads on the Anfrage after „Das warme Wasser“ and `fillCustomerContact`. */
export const SENT_TEXTS = ['Was geht nicht? Das warme Wasser', 'Musterweg 5, 12345 Musterstadt'] as const;
