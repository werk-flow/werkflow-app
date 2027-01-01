import type { Locator, Page } from '@playwright/test';
import {
  invoiceFixtureField,
  readSupplierRegistration,
  type PersistedSupplierRegistration,
} from '../../golden/support/db/invoices';

import { openMenuItem } from '../../golden/support/steps/shared';

import { INVOICE_STATUS_LABELS, type InvoiceStatus } from '../../../lib/invoices/types';

// Copy and structure of an invoice page (components/rechnungen/,
// app/(app)/rechnungen/[invoiceId]/page.tsx) for the invoice audits.

const CANCEL_MODES = {
  cancel: { action: 'Stornieren', verb: 'stornieren', submit: 'Stornorechnung ausstellen' },
  correct: { action: 'Korrigieren', verb: 'korrigieren', submit: 'Stornieren und Entwurf anlegen' },
} as const;

type CancelMode = keyof typeof CANCEL_MODES;

const DRAFT_TITLE = 'Rechnungsentwurf';
const REASON_LABEL = 'Grund der Stornierung';
const CHAIN_TITLE = 'Storno und Korrektur';

export function invoicePhoneFilter(page: Page) {
  const cancelled = INVOICE_STATUS_LABELS.storniert;
  return {
    open: page.getByRole('button', { name: 'Filter', exact: true }),
    cancelled: page.getByRole('radio', { name: cancelled, exact: true }),
    showResults: page.getByRole('button', { name: 'Ergebnisse anzeigen' }),
    chip: page.getByRole('button', { name: `Status: ${cancelled} entfernen` }),
  };
}

/** The title of an issued invoice („Rechnung RE-…“) or, without a number, of a draft. */
export function invoiceTitle(invoiceNumber: string | null): string {
  return invoiceNumber === null ? DRAFT_TITLE : `Rechnung ${invoiceNumber}`;
}

/** The page's heading, named by its title. */
export function invoicePageHeading(page: Page, title: string): Locator {
  return page.getByRole('main').getByRole('heading', { level: 1, name: title, exact: true });
}

/** The status badge under the title: „Storno und Korrektur“ further down has badges of its own. */
export function invoiceHeaderStatus(page: Page, status: InvoiceStatus): Locator {
  return page
    .getByRole('main')
    .locator('.record-summary')
    .getByText(INVOICE_STATUS_LABELS[status], { exact: true });
}

/** „Korrigieren“ beside the title, where a phone has it in „Weitere Aktionen“ instead. */
export function invoiceCorrectAction(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: CANCEL_MODES.correct.action, exact: true });
}

/**
 * „Weitere Aktionen“, which holds an issued invoice's „Stornieren“ and stands only while it can be
 * cancelled, or a draft's „Entwurf löschen“.
 */
export function invoiceActionsMenu(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: 'Weitere Aktionen', exact: true });
}

/** Whether the mode's action stands in the menu at this width: „Stornieren“ always, „Korrigieren“ on a phone. */
function actionInMenu(page: Page, mode: CancelMode): boolean {
  return mode === 'cancel' || (page.viewportSize()?.width ?? 0) < 768;
}

/** The control that opens the mode's dialog; one in the menu is answered with the menu open. */
export async function invoiceCancelTrigger(page: Page, mode: CancelMode): Promise<Locator> {
  if (!actionInMenu(page, mode)) return invoiceCorrectAction(page);
  return openMenuItem(
    invoiceActionsMenu(page),
    page.getByRole('menuitem', { name: CANCEL_MODES[mode].action, exact: true }),
  );
}

/** What has the focus again once that dialog closed: the button, or the menu's button. */
export function invoiceCancelReturn(page: Page, mode: CancelMode): Locator {
  return actionInMenu(page, mode) ? invoiceActionsMenu(page) : invoiceCorrectAction(page);
}

/** Opens „Stornieren“ or „Korrigieren“, gives the reason and confirms. */
export async function cancelInvoiceViaDialog(
  page: Page,
  options: { invoiceNumber: string; mode: CancelMode; reason: string },
): Promise<void> {
  const copy = CANCEL_MODES[options.mode];
  await (await invoiceCancelTrigger(page, options.mode)).click();
  const dialog = page.getByRole('dialog', {
    name: `${invoiceTitle(options.invoiceNumber)} ${copy.verb}?`,
    exact: true,
  });
  await dialog.getByLabel(REASON_LABEL).fill(options.reason);
  await dialog.getByRole('button', { name: copy.submit, exact: true }).click();
}

/** The section „Storno und Korrektur“ that lists the chain. */
export function invoiceChain(page: Page): Locator {
  return page.getByRole('main').getByRole('region', { name: CHAIN_TITLE, exact: true });
}

/** The chain's row of the page's own invoice, which is no link. */
export function invoiceChainCurrent(chain: Locator): Locator {
  return chain.locator('[aria-current="page"]');
}

/** A chain link that names „Rechnung …“, „Stornorechnung …“ or „Korrektur ohne Nummer“, beside its date and state. */
export function invoiceChainLink(chain: Locator, label: string | RegExp): Locator {
  return chain.getByRole('link', { name: label });
}

/** What names a Stornorechnung in the chain, any number. */
export const STORNO_CHAIN_LABEL = /Stornorechnung [A-Z]+-[\d-]+/;

/** The label of a correction draft's chain link. */
export const CORRECTION_DRAFT_CHAIN_LABEL = 'Korrektur ohne Nummer';

export const paymentCopy = {
  payment: 'Zahlung erfassen',
  amount: 'Betrag',
  noResults: 'Keine offenen Posten gefunden',
  openInvoice: /^Rechnung öffnen/,
  history: 'Zahlungen',
  menu: 'Aktionen öffnen',
  undo: 'Zurücknehmen',
  reversal: 'Zahlung zurücknehmen',
  mistake: 'Falscher Betrag',
  reason: 'Grund',
  open: (amount: string) => 'Offen' + amount + ' €',
};

export function uploadLayer(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Rechnungen hochladen' });
}

/** The second file has the same bytes. Each batch has its own content, also on the next audit width. */
export async function uploadInvoices(
  page: Page,
  names: string[],
  supplied?: { mimeType: string; buffer: Buffer },
): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Rechnung hochladen', exact: true }).click();
  const file = supplied ?? {
    mimeType: 'application/xml',
    buffer: Buffer.from('<Scan>' + crypto.randomUUID() + '</Scan>'),
  };
  await (await chooser).setFiles(names.map((name) => ({ name, ...file })));
}
export async function offerDuplicate(page: Page): Promise<Locator> {
  await uploadInvoices(page, ['Beleg.xml', incomingUploadCopy.copy]);
  return uploadLayer(page).getByRole('button', { name: 'Trotzdem aufnehmen' });
}

/** Use the response only to locate the registration in this audit's organization. */
export async function nextSupplierRegistration(
  page: Page,
  orgId: string,
): Promise<PersistedSupplierRegistration> {
  const response = await page.waitForResponse(
    (response) =>
      response.ok() &&
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/eingangsrechnungen',
  );
  return readSupplierRegistration(orgId, invoiceFixtureField(await response.json(), 'supplierInvoiceId'));
}

export async function acceptDuplicate(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Rechnung trotzdem aufnehmen?' });
  await dialog.getByRole('textbox', { name: 'Grund' }).fill(incomingUploadCopy.reason);
  await dialog.getByRole('button', { name: 'Trotzdem aufnehmen' }).click();
}

export const incomingUploadCopy = {
  pending: '1 von 2 abgeschlossen',
  accepted: '2 Rechnungen sind aufgenommen.',
  copy: 'Kopie.xml',
  reason: 'Zweite Lieferung mit gleichem Beleg',
};

export const supplierPaymentCopy = {
  skonto: 'Skonto',
  payment: 'Zahlung',
  offset: 'Verrechnen',
  offsetDialog: 'Gutschrift verrechnen',
  linkedCredit: 'Verrechnet mit Gutschrift ',
  linkedInvoice: 'Verrechnet mit Rechnung ',
};
