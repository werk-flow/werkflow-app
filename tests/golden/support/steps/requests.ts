import { expect, type Locator, type Page } from '@playwright/test';
import { REQUEST_STATUS_LABELS } from '../../../../lib/requests/types';
import { documentOpenButton, documentsRegion, uploadIntoDocumentsSection } from './documents';
import { workTemplateSelect } from './work-creation';
import { hydratedAndSettled, pressKey, settledBeforeTimeout } from './interaction';
import { getRequestById, type PersistedRequest } from '../db/requests';
import {
  assignDespiteQualificationWarning,
  confirmed,
  customerPicker,
  customerPickerSearch,
  expectBannerAfter,
  expectVisibleAfterSave,
  openMenuItem,
  selectFromSearchable,
  SHARED_COPY,
  typeIntoDatePickerById,
  typeIntoDateTimeField,
  visibleText,
} from './shared';

// P1-02: Anfragen (customer requests) and their conversion into work.

/**
 * Copy of the request list, the request dialogs and the request detail that no
 * pure product module owns (client components hold it). Category, urgency,
 * source, status and close-reason labels come from lib/requests/types.
 */
const REQUEST_COPY = {
  navLink: 'Anfragen',
  capture: 'Anfrage erfassen',
  captureTitle: 'Neue Anfrage erfassen',
  search: 'Anfragen durchsuchen',
  refreshList: 'Liste aktualisieren',
  promoteCaller: 'Als neuen Kunden anlegen',
  noAssignee: 'Niemand zuständig',
  convert: 'Umwandeln',
  convertTitle: 'Anfrage umwandeln',
  convertToJob: 'In Auftrag umwandeln',
  convertToProject: 'In Projekt umwandeln',
  projectTab: 'Projekt',
  convertedJobLink: /Auftrag AUF-/,
  matchCustomer: 'Vorhandenem Kunden zuordnen',
  matchTitle: 'Kunden zuordnen',
  match: 'Zuordnen',
  /** The detail header's menu with the status steps and the close action. */
  moreActions: 'Weitere Aktionen',
  close: 'Schließen',
  closeTitle: 'Anfrage ohne Auftrag schließen',
  closeReasonLabel: 'Grund *',
  closeSubmit: 'Anfrage schließen',
  editTitle: 'Anfrage bearbeiten',
  convertToService: 'Als Servicefall übernehmen',
  convertToServiceTitle: 'Anfrage als Servicefall übernehmen?',
  attachToWork: 'Zu Arbeit hinzufügen',
  attachToWorkTitle: 'Zu bestehender Arbeit hinzufügen',
  billingParties: 'Auftraggeber und Rechnungsempfänger ändern',
  billingPartiesTitle: 'Auftraggeber und Rechnungsempfänger',
} as const;

/** The row actions of the request's contextual „Dokumente & Bilder“ frame. */
const REQUEST_DOCUMENT_COPY = {
  actions: 'Dateiaktionen öffnen',
  moveToTrash: 'In Papierkorb verschieben',
  movedToTrash: 'Datei wurde in den Papierkorb verschoben.',
} as const;

/** Texts of the request detail and its dialogs that specs assert. */
export const REQUEST_DETAIL_TEXT = {
  callerFacts: 'Erfasste Anruferdaten',
  /** The history entry of the creation. */
  captured: 'Anfrage erfasst',
  /** The history entry of an Anfrage a customer sent through a photo link. */
  sentByCustomer: 'Vom Kunden geschickt',
  closedWithoutWork: 'Ohne Auftrag geschlossen',
  converted: 'Diese Anfrage wurde umgewandelt',
  /** The conversion dialog's promise that it plans nothing by itself. */
  noAutomaticScheduling: 'Nichts wird automatisch terminiert.',
  /** The empty planned-date picker of the conversion dialog. */
  noPlannedDate: 'Datum wählen',
  /** The banner after an unknown caller became a customer. */
  callerPromoted: 'Kunde wurde angelegt und der Anfrage zugeordnet.',
  /** The origin line of converted work that links back to its request. */
  workOrigin: 'Entstanden aus',
} as const;

/** The status tabs of the request list, keyed by the URL value each one commits. */
const REQUEST_STATUS_TABS = {
  aktiv: 'Aktiv',
  umgewandelt: REQUEST_STATUS_LABELS.umgewandelt,
  geschlossen: REQUEST_STATUS_LABELS.geschlossen,
  alle: 'Alle',
} as const;

/**
 * The detail's status actions, where each sits (a header button or an item of
 * „Weitere Aktionen“), the banner each one confirms with, and the menu item it offers next.
 */
const REQUEST_STATUS_ACTIONS = {
  clarify: {
    action: 'In Klärung setzen',
    role: 'menuitem',
    banner: 'Anfrage ist jetzt in Klärung.',
    next: 'Zurück auf Offen',
  },
  reopen: {
    action: 'Wieder öffnen',
    role: 'button',
    banner: 'Anfrage wurde wieder geöffnet.',
    next: 'In Klärung setzen',
  },
} as const;

function mainNavigation(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Hauptnavigation', exact: true });
}

/**
 * A link of the rendered sidebar, whichever comes first: its loading skeleton carries the same
 * navigation name but no link, so a visible one proves the role's real navigation rendered.
 */
export function renderedMainNavigation(page: Page): Locator {
  return mainNavigation(page).getByRole('link').first();
}

/** The sidebar entry of the request list. */
export function requestsNavLink(page: Page): Locator {
  return mainNavigation(page).getByRole('link', { name: REQUEST_COPY.navLink, exact: true });
}

/** An employee must see neither the sidebar entry nor a dashboard shortcut to open requests. */
export function linksMentioningRequests(page: Page): Locator {
  return page.getByRole('link', { name: REQUEST_COPY.navLink });
}

/** The capture action: the list header trigger, or the dialog's submit when scoped to the dialog. */
export function requestCaptureButton(scope: Page | Locator): Locator {
  return scope.getByRole('button', { name: REQUEST_COPY.capture, exact: true });
}

/** The assignee picker's option for no responsible person. */
export function noAssigneeOption(listbox: Locator): Locator {
  return listbox.getByRole('option').filter({ hasText: REQUEST_COPY.noAssignee });
}

/** The request list's search field. */
export function requestSearchField(page: Page): Locator {
  return page.getByRole('textbox', { name: REQUEST_COPY.search, exact: true });
}

/** The request list's refresh action. */
export function requestListRefreshButton(page: Page): Locator {
  return page.getByRole('button', { name: REQUEST_COPY.refreshList, exact: true });
}

/** The capture dialog, named by its title. */
export function requestCaptureDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: REQUEST_COPY.captureTitle, exact: true });
}

/** The conversion dialog, named by its heading. */
export function requestConversionDialog(page: Page): Locator {
  return page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: REQUEST_COPY.convertTitle }),
  });
}

/** Promotes the unknown caller of a request into a customer. */
export function promoteCallerButton(page: Page): Locator {
  return page.getByRole('button', { name: REQUEST_COPY.promoteCaller });
}

/** The once-only conversion action on a request detail. */
export function requestConvertButton(page: Page): Locator {
  return page.getByRole('button', { name: REQUEST_COPY.convert });
}

/** The conversion dialog's job submit. */
export function convertToJobSubmit(dialog: Locator): Locator {
  return dialog.getByRole('button', { name: REQUEST_COPY.convertToJob });
}

/** The link from a converted request to its job. */
export function convertedJobLink(page: Page): Locator {
  return page.getByRole('link', { name: REQUEST_COPY.convertedJobLink });
}

/** The link from converted work back to its request. */
export function requestBacklink(page: Page, requestNumber: string): Locator {
  return page.getByRole('link', { name: `Anfrage ${requestNumber}` });
}

/** The detail header's „Weitere Aktionen“ menu button. */
export function requestMoreActionsButton(page: Page): Locator {
  return page.getByRole('button', { name: REQUEST_COPY.moreActions, exact: true });
}

/** Opens „Weitere Aktionen“ with the keyboard and returns its item of that name. */
function openRequestMenuItem(page: Page, name: string): Promise<Locator> {
  return openMenuItem(requestMoreActionsButton(page), page.getByRole('menuitem', { name, exact: true }));
}

/** Opens „Weitere Aktionen“ and returns its item that closes the request without work. */
export function openRequestCloseItem(page: Page): Promise<Locator> {
  return openRequestMenuItem(page, REQUEST_COPY.close);
}

/** The fields of the capture, close and conversion dialogs, by their DOM id. */
const REQUEST_FIELD_IDS = {
  summary: 'request-summary',
  number: 'request-number',
  receivedAtDate: 'request-received-at-date',
  category: 'request-category',
  urgency: 'request-urgency',
  source: 'request-source',
  assignee: 'request-assignee',
  closeReason: 'close-reason',
  convertTitle: 'convert-title',
  convertDescription: 'convert-description',
  convertSite: 'convert-site',
  convertContact: 'convert-contact',
  convertDate: 'convert-date',
  convertNumber: 'convert-number',
} as const;

/** A field of an open request dialog. */
export function requestField(dialog: Locator, field: keyof typeof REQUEST_FIELD_IDS): Locator {
  return dialog.locator(`#${REQUEST_FIELD_IDS[field]}`);
}

/** The close dialog's required reason label. */
export function requestCloseReasonLabel(dialog: Locator): Locator {
  return dialog.getByText(REQUEST_COPY.closeReasonLabel, { exact: true });
}

/** The close dialog, named by its title. */
export function requestCloseDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: REQUEST_COPY.closeTitle, exact: true });
}

export async function requestEditTrigger(page: Page): Promise<Locator> {
  await expect(requestMoreActionsButton(page)).toBeVisible();
  const button = requestEditButton(page);
  return (await button.isVisible()) ? button : openRequestMenuItem(page, SHARED_COPY.action.edit);
}

/** On desktop this opens the dialog directly. On a phone its menu owns the focus return. */
export function requestEditButton(page: Page): Locator {
  return page.getByRole('button', { name: SHARED_COPY.action.edit, exact: true });
}

/** The edit dialog, named by its title. */
export function requestEditDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: REQUEST_COPY.editTitle, exact: true });
}

/** The detail header's action that takes a request with customer and site over as a service case. */
export function requestConvertToServiceButton(page: Page): Locator {
  return page.getByRole('button', { name: REQUEST_COPY.convertToService, exact: true });
}

/** The confirmation of the service-case takeover, named by its title. */
export function requestConvertToServiceDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: REQUEST_COPY.convertToServiceTitle, exact: true });
}

/** The detail header's action that adds a request with a customer to that customer's open work. */
export function requestAttachToWorkButton(page: Page): Locator {
  return page.getByRole('button', { name: REQUEST_COPY.attachToWork, exact: true });
}

/** The dialog that lists the customer's open work, named by its title. */
export function requestAttachToWorkDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: REQUEST_COPY.attachToWorkTitle, exact: true });
}

/** The Details card's action that chooses the Auftraggeber and the Rechnungsempfänger. */
export function requestBillingPartiesButton(page: Page): Locator {
  return page.getByRole('button', { name: REQUEST_COPY.billingParties, exact: true });
}

/** The dialog that chooses the Auftraggeber and the Rechnungsempfänger, named by its title. */
export function billingPartiesDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: REQUEST_COPY.billingPartiesTitle, exact: true });
}

/** The customer card's action that matches an unknown caller to an existing customer. */
export function requestMatchCustomerButton(page: Page): Locator {
  return page.getByRole('button', { name: REQUEST_COPY.matchCustomer, exact: true });
}

/** The dialog that matches a request to an existing customer, named by its title. */
export function requestMatchCustomerDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: REQUEST_COPY.matchTitle, exact: true });
}

export function requestCloseSubmit(dialog: Locator): Locator {
  return dialog.getByRole('button', { name: REQUEST_COPY.closeSubmit });
}

/** Moves a file of the request's „Dokumente & Bilder“ frame to the trash through its row menu. */
export async function moveRequestDocumentToTrash(page: Page, fileName: string): Promise<void> {
  const row = confirmed(documentsRegion(page.getByRole('main')).locator('[data-row-id]')).filter({
    has: documentOpenButton(page, fileName),
  });
  await row.getByRole('button', { name: REQUEST_DOCUMENT_COPY.actions }).click();
  await page.getByRole('menuitem', { name: REQUEST_DOCUMENT_COPY.moveToTrash }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: REQUEST_DOCUMENT_COPY.moveToTrash })
    .click();
}

/** The confirmation that a request file moved to the trash. */
export function requestDocumentTrashedMessage(page: Page): Locator {
  return visibleText(page, REQUEST_DOCUMENT_COPY.movedToTrash);
}

// The request list is server-paged: a tab and the search navigate through the
// URL (?status=, ?q=), the search after a 250 ms debounce. The URL commits
// when the server page for that selection arrived, so an assertion after
// these steps reads the selected page and never the previous one.
export async function showRequestStatus(page: Page, status: keyof typeof REQUEST_STATUS_TABS): Promise<void> {
  await page.getByRole('tab', { name: REQUEST_STATUS_TABS[status], exact: true }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get('status') === status);
}

export async function searchRequests(page: Page, query: string): Promise<void> {
  await page.getByLabel(REQUEST_COPY.search).fill(query);
  await expect(page).toHaveURL((url) => (url.searchParams.get('q') ?? '') === query);
}

export async function createRequestViaDialog(
  page: Page,
  options: {
    summary: string;
    requestNumber?: string;
    clientName?: string;
    siteName?: string;
    contactName?: string;
    callerName?: string;
    callerPhone?: string;
    callerEmail?: string;
    callerAddress?: string;
    details?: string;
    categoryLabel?: string;
    urgencyLabel?: string;
    sourceLabel?: string;
    receivedAtLocal?: string;
    assigneeName?: string;
  },
): Promise<PersistedRequest> {
  if ((options.siteName || options.contactName) && !options.clientName) {
    throw new Error('createRequestViaDialog: siteName/contactName require clientName');
  }

  await page.goto('/anfragen');
  await requestCaptureButton(page).click();
  await expect(page.getByRole('heading', { name: REQUEST_COPY.captureTitle })).toBeVisible();

  await page.locator('#request-summary').fill(options.summary);
  if (options.requestNumber !== undefined) {
    const requestNumberInput = page.locator('#request-number');
    // The generated suggestion arrives asynchronously. Let it settle before
    // replacing it so Playwright cannot interleave both controlled updates.
    await expect(requestNumberInput).toHaveValue(/.+/);
    await requestNumberInput.fill(options.requestNumber);
    await expect(requestNumberInput).toHaveValue(options.requestNumber);
  }

  if (options.categoryLabel) {
    await page.locator('#request-category').click();
    await page.getByRole('option', { name: options.categoryLabel, exact: true }).click();
  }
  if (options.urgencyLabel) {
    await page.locator('#request-urgency').click();
    await page.getByRole('option', { name: options.urgencyLabel, exact: true }).click();
  }
  if (options.receivedAtLocal) {
    await typeIntoDateTimeField(page.getByRole('dialog'), 'request-received-at', options.receivedAtLocal);
  }

  if (options.clientName) {
    // Same searchable customer combobox as the job dialog.
    await customerPicker(page).click();
    await customerPickerSearch(page).fill(options.clientName);
    await page
      .getByRole('listbox')
      .getByRole('option')
      .filter({ hasText: options.clientName })
      .first()
      .click();
  }

  if (options.siteName) {
    await expect(page.locator('#request-site')).toBeVisible();
    await selectFromSearchable(page, page.locator('#request-site'), options.siteName);
  }
  if (options.contactName) {
    await expect(page.locator('#request-contact')).toBeVisible();
    await selectFromSearchable(page, page.locator('#request-contact'), options.contactName);
  }

  if (options.callerName) {
    await page.locator('#request-caller-name').fill(options.callerName);
  }
  if (options.callerPhone) {
    await page.locator('#request-caller-phone').fill(options.callerPhone);
  }
  if (options.callerEmail) {
    await page.locator('#request-caller-email').fill(options.callerEmail);
  }
  if (options.callerAddress) {
    await page.locator('#request-caller-address').fill(options.callerAddress);
  }
  if (options.details) {
    await page.locator('#request-details').fill(options.details);
  }
  if (options.sourceLabel) {
    await page.locator('#request-source').click();
    await page.getByRole('option', { name: options.sourceLabel, exact: true }).click();
  }
  if (options.assigneeName) {
    await selectFromSearchable(page, page.locator('#request-assignee'), options.assigneeName);
  }

  // The submit button carries the same label as the header trigger; scope it
  // to the dialog. Success navigates straight to the new request detail.
  await requestCaptureButton(page.getByRole('dialog')).click();
  await page.waitForURL(/\/anfragen\/[0-9a-f-]{36}/);
  await expect(visibleText(page, options.summary)).toBeVisible();

  const requestId = page.url().match(/\/anfragen\/([0-9a-f-]{36})/)?.[1];
  if (!requestId) {
    throw new Error('createRequestViaDialog: could not read the request id from the URL');
  }
  return getRequestById(requestId);
}

export async function uploadDocumentOnRequestDetail(
  page: Page,
  filePath: string,
  expectedFileName: string,
): Promise<void> {
  // Assumes the request detail page is already open.
  await uploadIntoDocumentsSection(page, filePath, expectedFileName);
}

export async function convertRequestToJobViaDialog(
  page: Page,
  options?: {
    clientName?: string;
    plannedDate?: string;
    workTemplateName?: string;
    qualificationOverrideReason?: string;
  },
): Promise<void> {
  await requestConvertButton(page).click();
  await expect(page.getByRole('heading', { name: REQUEST_COPY.convertTitle })).toBeVisible();

  if (options?.clientName) {
    // Unknown-caller requests must resolve the customer inside the dialog.
    await customerPicker(page.getByRole('dialog')).click();
    await customerPickerSearch(page).fill(options.clientName);
    await page
      .getByRole('listbox')
      .getByRole('option')
      .filter({ hasText: options.clientName })
      .first()
      .click();
  }

  if (options?.plannedDate) {
    await typeIntoDatePickerById(page.getByRole('dialog'), 'convert-date', options.plannedDate);
  }
  if (options?.workTemplateName) {
    await selectFromSearchable(
      page,
      workTemplateSelect(page.getByRole('dialog'), 'job'),
      options.workTemplateName,
    );
  }

  // The job number is suggested asynchronously after the dialog opens;
  // submitting before it arrives fails validation like it would for a user.
  await expect(page.locator('#convert-number')).toHaveValue(/.+/);

  await convertToJobSubmit(page.getByRole('dialog')).click();
  if (options?.qualificationOverrideReason) {
    await assignDespiteQualificationWarning(page, options.qualificationOverrideReason);
  }
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(visibleText(page, REQUEST_DETAIL_TEXT.converted)).toBeVisible();
}

export async function matchRequestToExistingCustomer(page: Page, clientName: string): Promise<void> {
  await page.getByRole('button', { name: REQUEST_COPY.matchCustomer }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: REQUEST_COPY.matchTitle })).toBeVisible();
  await customerPicker(dialog).click();
  await customerPickerSearch(page).fill(clientName);
  await page.getByRole('listbox').getByRole('option').filter({ hasText: clientName }).first().click();
  await dialog.getByRole('button', { name: REQUEST_COPY.match, exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expectVisibleAfterSave(page, clientName);
}

export async function convertRequestToProjectViaDialog(
  page: Page,
  projectNumber: string,
  workTemplateName?: string,
): Promise<void> {
  await requestConvertButton(page).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: REQUEST_COPY.convertTitle })).toBeVisible();
  await dialog.getByRole('tab', { name: REQUEST_COPY.projectTab }).click();
  await expect(dialog.locator('#convert-number')).toHaveValue(/.+/);
  await dialog.locator('#convert-number').fill(projectNumber);
  if (workTemplateName) {
    await selectFromSearchable(page, workTemplateSelect(dialog, 'project'), workTemplateName);
  }
  await dialog.getByRole('button', { name: REQUEST_COPY.convertToProject }).click();
  await expect(dialog).toHaveCount(0);
  await expect(visibleText(page, REQUEST_DETAIL_TEXT.converted)).toBeVisible();
}

export async function setRequestStatusFromDetail(
  page: Page,
  change: keyof typeof REQUEST_STATUS_ACTIONS,
): Promise<void> {
  const { action, role, banner, next } = REQUEST_STATUS_ACTIONS[change];
  const control =
    role === 'menuitem'
      ? await openRequestMenuItem(page, action)
      : page.getByRole(role, { name: action, exact: true });
  // The header shows the target status with the click; the banner confirms
  // the write, and only then is the reload below a read of persisted state.
  await expectBannerAfter(page, banner, () => control.click());
  await expectRequestMenuOffers(page, next);
  await page.reload();
  await expectRequestMenuOffers(page, next);
}

/** „Weitere Aktionen“ offers the named item; the menu closes again so the next step starts from the page. */
async function expectRequestMenuOffers(page: Page, name: string): Promise<void> {
  const item = await openRequestMenuItem(page, name);
  await pressKey(page, 'Escape');
  await expect(item).toHaveCount(0);
}

export async function closeRequestViaDialog(page: Page, reasonLabel: string): Promise<void> {
  const detailUrl = page.url();
  // eslint-disable-next-line test-hygiene/no-polling-loop -- backlog: no signal names a pending debounced refresh yet (enforcement-ladder-backlog.md)
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (page.url() !== detailUrl) await page.goto(detailUrl);
    // The request-created event can reach the newly mounted detail page after
    // navigation. Drain the shared 150 ms router-refresh debounce (REALTIME_DEBOUNCE_MS) first.
    // eslint-disable-next-line test-hygiene/no-wall-clock-wait -- backlog: no signal names a pending debounced refresh yet (enforcement-ladder-backlog.md)
    await page.waitForTimeout(300);
    if (page.url() !== detailUrl) {
      if (attempt === 0) continue;
      throw new Error('closeRequestViaDialog: detail route refreshed away');
    }

    await (await openRequestCloseItem(page)).click();
    await expect(page.getByRole('heading', { name: REQUEST_COPY.closeTitle })).toBeVisible();
    const dialog = page.getByRole('dialog');
    try {
      await dialog.locator('#close-reason').click({ timeout: 5_000 });
      await page.getByRole('option', { name: reasonLabel, exact: true }).click({ timeout: 5_000 });
      await requestCloseSubmit(dialog).click({ timeout: 5_000 });
      await expect(page.getByRole('dialog')).toHaveCount(0);
    } catch (error) {
      // best-effort: the step already failed; a dialog this probe cannot read counts as interrupted for
      // the one bounded retry, and a failure on the retry rethrows the step error, not the probe error.
      const dialogWasInterrupted = page.url() !== detailUrl || !(await dialog.isVisible().catch(() => false));
      if (attempt === 0 && dialogWasInterrupted) continue;
      throw error;
    }

    // Reload from the server so success cannot be confused with a client-side
    // modal close that raced the Realtime refresh.
    await page.goto(detailUrl);
    const persistedClosedReason = await settledBeforeTimeout(
      visibleText(page, REQUEST_DETAIL_TEXT.closedWithoutWork).waitFor({ state: 'visible', timeout: 5_000 }),
    );
    if (persistedClosedReason) return;
    if (attempt === 1) {
      throw new Error('closeRequestViaDialog: request remained open after retry');
    }
  }
}

/**
 * Closes the open request without work on its detail, which the person
 * reached inside the app, and waits for the detail to show it closed. It
 * never loads the page again: a journey that proves a live outcome keeps its
 * document.
 */
export async function closeRequestOnDetail(page: Page, reasonLabel: string): Promise<void> {
  await hydratedAndSettled(page);
  await (await openRequestCloseItem(page)).click();
  const dialog = requestCloseDialog(page);
  await requestField(dialog, 'closeReason').click();
  await page.getByRole('option', { name: reasonLabel, exact: true }).click();
  await requestCloseSubmit(dialog).click();
  await expect(dialog).toBeHidden();
  await expect(confirmed(visibleText(page, REQUEST_DETAIL_TEXT.closedWithoutWork))).toBeVisible();
}

// Assigns a responsible person on the currently open request detail page via
// the edit dialog (P1-02 storage, first surfaced as an ownership signal here).
export async function assignRequestAssigneeViaEditDialog(page: Page, assigneeName: string): Promise<void> {
  await (await requestEditTrigger(page)).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await selectFromSearchable(page, dialog.locator('#edit-request-assignee'), assigneeName);
  await dialog.getByRole('button', { name: SHARED_COPY.action.save, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectVisibleAfterSave(page, assigneeName);
}
