import type { Locator, Page } from '@playwright/test';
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
