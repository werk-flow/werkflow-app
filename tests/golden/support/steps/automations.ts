import { expect, type Locator, type Page } from '@playwright/test';
import { expectDefined } from '../../../../lib/testing/spec-support/expect-defined';
import { expectDocumentImageShown } from './documents';
import { dismissDialog } from './interaction';
import { confirmed, visibleText } from './shared';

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
  page.getByRole('alertdialog', { name: `Link für „${customer}“ löschen?`, exact: true });

/** Opens the customer's case from the list of its stage. */
export async function openPhotoCase(page: Page, customer: string): Promise<void> {
  await photoCaseRow(page, customer).getByRole('link').click();
  await expect(
    page.getByRole('heading', { name: customer, level: 1 }).filter({ visible: true }),
  ).toBeVisible();
}

/** The case page's deletion, in the menu of its header. */
export async function openPhotoCaseDeletion(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Weitere Aktionen', exact: true }).click();
  return page.getByRole('menuitem', { name: 'Löschen', exact: true });
}

/** The case's PDF from the press to the finished file. */
export const casePdfDialog = (page: Page): Locator =>
  page.getByRole('dialog', { name: 'Als PDF', exact: true });

/** A phone holds the page's actions in the menu of its header. */
const onPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 0) < 768;

/** What keeps the focus around the PDF: „Als PDF“, or on a phone the menu that holds it. */
export const casePdfButton = (page: Page): Locator =>
  page.getByRole('button', { name: onPhone(page) ? 'Weitere Aktionen' : 'Als PDF', exact: true });

/** „Als PDF“, with the phone's menu opened first. */
export async function casePdfTrigger(page: Page): Promise<Locator> {
  if (!onPhone(page)) return casePdfButton(page);
  await casePdfButton(page).click();
  return page.getByRole('menuitem', { name: 'Als PDF', exact: true });
}

export const askCustomerButton = (page: Page): Locator =>
  page.getByRole('button', { name: 'Noch etwas anfordern', exact: true }).filter({ visible: true });

export const askCustomerDialog = (page: Page): Locator =>
  page.getByRole('dialog', { name: 'Noch etwas anfordern', exact: true });

/** Asks the customer of a sent case for more; the dialog with the finished message stays open. */
export async function askCustomer(page: Page, customer: string, wanted: string): Promise<void> {
  await askCustomerButton(page).click();
  const form = askCustomerDialog(page);
  await form.getByRole('textbox', { name: 'Was fehlt noch?' }).fill(wanted);
  await form.getByRole('button', { name: 'Link erstellen', exact: true }).click();
  await expect(photoLinkMessageButton(photoLinkDialog(page, customer), 'E-Mail')).toBeVisible();
}

/** The part of the case page under one title. */
export const photoCaseSection = (page: Page, title: string | RegExp): Locator =>
  page.getByRole('region', { name: title });

/** A photo of the case page. */
const casePhoto = (page: Page, title: string): Locator =>
  page.getByRole('button', { name: `${title} groß ansehen`, exact: true });

/** Opens a photo of the case full screen, waits until it shows, and closes it again. */
export async function viewCasePhoto(page: Page, title: string): Promise<void> {
  await casePhoto(page, title).click();
  const viewer = page.getByRole('dialog', { name: title, exact: true });
  await expectDocumentImageShown(viewer, title);
  await dismissDialog(viewer);
}

/** The case page's reason once an Auftrag came from the case. */
export const photoCaseKeptForWork = (page: Page): Locator =>
  visibleText(page, 'weil daraus schon Arbeit entstanden ist');

/** A stage of the chart, with its number of customers when the test owns all of them. */
export const photoCaseStage = (page: Page, stage: string, count?: number): Locator =>
  page
    .getByRole('button', {
      name: count === undefined ? stage : `${stage} ${count} ${count === 1 ? 'Kunde' : 'Kunden'}`,
    })
    .filter({ visible: true });

/** How the row says that one photo came which the customer has not sent yet. */
export const onePhotoArrived = (page: Page): Locator => visibleText(page, 'Ein Foto angekommen');

/** Creates a link for the customer; the dialog with the finished message stays open. */
export async function createPhotoLink(page: Page, customer: string, phone?: string): Promise<void> {
  await newPhotoLinkButton(page).click();
  const form = newPhotoLinkDialog(page);
  await form.getByRole('textbox', { name: 'Name' }).fill(customer);
  if (phone) await form.getByRole('textbox', { name: 'Handynummer' }).fill(phone);
  await form.getByRole('button', { name: 'Link erstellen', exact: true }).click();
  await expect(photoLinkMessageButton(photoLinkDialog(page, customer), 'E-Mail')).toBeVisible();
}

/** The link's address on the tested server, from the address of a message button. */
export const photoLinkAddress = (message: string | null): string =>
  expectDefined(
    /\/fotos#[A-Za-z0-9]{43}/.exec(decodeURIComponent(message ?? ''))?.[0],
    'the link in the message',
  );

/** The code to read out, as the open dialog shows it. */
export const photoLinkCode = (dialog: Locator): Locator => dialog.getByText(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
