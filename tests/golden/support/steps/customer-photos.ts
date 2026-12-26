import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import { openPage } from '../streamed-content';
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

/** Opens the link and passes the first two steps. */
export async function openCustomerQuestions(page: Page, address: string, topic: string): Promise<void> {
  await page.goto(address);
  await press(page, 'Los geht’s');
  await expect(customerStep(page, 'Worum geht es?')).toBeVisible();
  await press(page, topic);
  await expect(customerStep(page, topic)).toBeVisible();
}

export async function openCustomerContact(page: Page): Promise<void> {
  await press(page, 'Weiter');
  await expect(customerStep(page, 'Wo sind Sie zu erreichen?')).toBeVisible();
}

export async function fillCustomerContact(page: Page): Promise<void> {
  await page.getByRole('textbox', { name: 'Straße und Hausnummer' }).fill('Musterweg 5');
  await page.getByRole('textbox', { name: 'Postleitzahl' }).fill('12345');
  await page.getByRole('textbox', { name: 'Ort', exact: true }).fill('Musterstadt');
  await page.getByRole('textbox', { name: 'Telefon' }).fill('0170 5550109');
}

export const sendCustomerEntry = (page: Page): Promise<void> => press(page, 'Absenden');

export async function redeemCustomerCode(page: Page, code: string): Promise<void> {
  await page.getByRole('textbox', { name: 'Code' }).fill(code);
  await press(page, 'Weiter');
}

export const refusedCustomerCode = (page: Page): Locator => visibleText(page, 'Dieser Code passt nicht.');

/** What the office reads on the Anfrage after „Das warme Wasser“ and `fillCustomerContact`. */
export const SENT_TEXTS = ['Was geht nicht? Das warme Wasser', 'Musterweg 5, 12345 Musterstadt'] as const;
