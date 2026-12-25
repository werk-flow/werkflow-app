import { expect, type Locator, type Page } from '@playwright/test';
import { expectDefined } from '../../../../lib/testing/spec-support/expect-defined';
import { confirmed } from './shared';

/** „Neuer Link“ in the header on a computer and at the bottom of a phone. */
export const newPhotoLinkButton = (page: Page): Locator =>
  page.getByRole('button', { name: 'Neuer Link', exact: true }).filter({ visible: true });

export const newPhotoLinkDialog = (page: Page): Locator =>
  page.getByRole('dialog', { name: 'Neuer Link', exact: true });

export const photoLinkDialog = (page: Page, customer: string): Locator =>
  page.getByRole('dialog', { name: `Link für ${customer}`, exact: true });

/** A way to hand the finished message on, once the link is there. */
export const photoLinkMessageButton = (dialog: Locator, name: 'WhatsApp' | 'E-Mail' | 'SMS'): Locator =>
  dialog.getByRole('link', { name, exact: true });

export const photoCaseRow = (page: Page, customer: string): Locator =>
  confirmed(page.getByRole('group', { name: customer, exact: true }));

export const photoCaseReminderButton = (page: Page, customer: string): Locator =>
  photoCaseRow(page, customer).getByRole('button', { name: 'Erinnern', exact: true });

export const photoCaseMenuButton = (page: Page, customer: string): Locator =>
  photoCaseRow(page, customer).getByRole('button', { name: 'Aktionen öffnen', exact: true });

export const photoCaseDeletion = (page: Page, customer: string): Locator =>
  page.getByRole('alertdialog', { name: `Kunde „${customer}“ löschen?`, exact: true });

/** A stage of the chart with its number of customers. */
export const photoCaseStage = (page: Page, stage: string, count: number): Locator =>
  page
    .getByRole('button', { name: `${stage} ${count} ${count === 1 ? 'Kunde' : 'Kunden'}` })
    .filter({ visible: true });

/** Creates a link for the customer and returns its address on the tested server, read from the finished message. */
export async function createPhotoLink(page: Page, customer: string): Promise<string> {
  await newPhotoLinkButton(page).click();
  const form = newPhotoLinkDialog(page);
  await form.getByRole('textbox', { name: 'Name' }).fill(customer);
  await form.getByRole('button', { name: 'Link erstellen', exact: true }).click();
  const mail = photoLinkMessageButton(photoLinkDialog(page, customer), 'E-Mail');
  await expect(mail).toBeVisible();
  const message = decodeURIComponent((await mail.getAttribute('href')) ?? '');
  return expectDefined(/\/fotos#[A-Za-z0-9]{43}/.exec(message)?.[0], 'the link in the message');
}

/** The code to read out, as the open dialog shows it. */
export async function photoLinkCode(dialog: Locator): Promise<string> {
  const code = dialog.getByText(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  return (await code.innerText()).trim();
}
