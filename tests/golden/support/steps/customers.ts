import { expect, type Locator, type Page } from '@playwright/test';
import {
  CHANNEL_LABELS,
  PURPOSE_LABELS,
  STATE_LABELS,
} from '../../../../components/kunden/communication-preference-labels';
import { CLIENT_TYPE_LABELS, type ClientType } from '../../../../lib/jobs/types';
import type {
  CommunicationChannel,
  CommunicationPreferenceState,
  CommunicationPurpose,
} from '../../../../lib/customer-relationships/types';
import {
  confirmed,
  expectBannerAfter,
  expectVisibleAfterSave,
  listEntry,
  listPager,
  metadataField,
  pageHeader,
  selectFromSearchable,
  SHARED_COPY,
  typeIntoDateTimeField,
  visibleText,
} from './shared';

// Reusable business-step helpers. Golden-gate specs compose these steps; when
// a slice changes the UI, update the step here once and every gate follows.

/**
 * Copy of the customer list, the customer dialogs and the customer detail that
 * no pure product module owns (client components hold it). Customer types,
 * communication channels, purposes and states come from their product owners.
 */
const CUSTOMER_COPY = {
  addCustomer: 'Kunde hinzufügen',
  createTitle: 'Neuen Kunden anlegen',
  created: 'Kunde erfolgreich erstellt!',
  inlineCreate: 'Neuen Kunden erstellen',
  search: 'Kunden durchsuchen',
  pager: 'Kunden',
  detailTitle: 'Kundendetails',
  documentsTitle: 'Dokumente',
  customerNumber: 'Kundennummer',
  deleteCustomer: 'Kunde löschen',
  openActions: 'Aktionen öffnen',
  pageActions: 'Weitere Aktionen',
  rowDelete: 'Löschen',
  deleteConfirmTitle: 'Kunde löschen?',
  archiveCustomer: 'Kunde archivieren',
  rowArchive: 'Archivieren',
  archiveConfirmTitle: 'Kunde archivieren?',
  archiveInsteadTitle: 'Archivieren statt löschen?',
  archive: 'Archivieren',
  archivedNotice: /^Archiviert am /,
  listView: 'Kunden anzeigen',
  archivedView: 'Archivierte',
  addContact: 'Ansprechpartner hinzufügen',
  addPreference: 'Präferenz',
  communicationPreferences: 'Kontaktvorgaben',
  followUpFromTimeline: 'Hierzu nachfassen',
  followUpSourcePrefix: 'Quelle: ',
  continueWithReason: 'Begründet fortfahren',
  contactWarningLegalNote: /WerkFlow entscheidet nicht über die rechtliche Zulässigkeit/,
  contactWarningTitle: 'Kontaktvorgabe prüfen',
  rowEdit: 'Bearbeiten',
  editTitle: 'Kunde bearbeiten',
  addSite: 'Einsatzort hinzufügen',
  siteRoles: 'Rollen verwalten',
  siteRolesTitle: 'Rollen am Einsatzort',
  editCommunicationSettings: 'Allgemein bearbeiten',
  communicationSettingsTitle: 'Allgemeine Kontaktvorgaben',
  preferenceTitle: 'Kontaktpräferenz festhalten',
  createFollowUp: 'Nachfassaktion anlegen',
} as const;

/** Rows of „Kundendetails“, by their labels. */
const CUSTOMER_DETAIL_FIELDS = { name: 'Name', phone: 'Telefon' } as const;

/** The fields of the customer creation dialog, by their exact labels: „E-Mail“ is also part of „Rechnungs-E-Mail“. */
const CUSTOMER_FORM_FIELDS = {
  name: 'Name *',
  email: 'E-Mail',
  phone: 'Telefon',
  address: 'Adresse',
  notes: 'Notizen',
} as const;

const FOLLOW_UP_ACTIONS = {
  edit: 'bearbeiten',
  complete: 'erledigen',
  cancel: 'abbrechen',
} as const;

/** Texts of the customer detail that specs assert. */
export const CUSTOMER_TEXT = {
  primaryContact: 'Hauptkontakt',
  /** The mark of the primary site, and the name an adopted customer address gets. */
  primarySite: 'Hauptstandort',
  customerNumberTaken: 'Diese Kundennummer ist bereits vergeben.',
  followUpNeedsReassignment: 'Neu zuweisen',
  followUpCompleted: 'Nachfassaktion erledigt.',
  followUpCancelled: 'Nachfassaktion abgebrochen.',
  communicationNotConfigured: 'Noch keine Kontaktvorgaben hinterlegt.',
  communicationNoMessagesSent: 'Es werden keine Nachrichten versendet.',
  communicationDisclaimer:
    'Diese Angaben sind betriebliche Kontaktvorgaben und keine Aussage zur rechtlichen Zulässigkeit.',
  contactExceptionReasonRequired: 'Bitte begründe die Ausnahme.',
} as const;

export function addCustomerButton(page: Page): Locator {
  return page.getByRole('button', { name: CUSTOMER_COPY.addCustomer });
}

/** The heading of the customer creation dialog, from the list or inline from a work form. */
export function customerCreateHeading(page: Page): Locator {
  return page.getByRole('heading', { name: CUSTOMER_COPY.createTitle });
}

export function customerCreateDialog(page: Page): Locator {
  return page.getByRole('dialog').filter({ has: customerCreateHeading(page) });
}

/** Exact, so „E-Mail“ does not also match „Rechnungs-E-Mail“. */
export function customerFormField(scope: Locator, field: keyof typeof CUSTOMER_FORM_FIELDS): Locator {
  return scope.getByLabel(CUSTOMER_FORM_FIELDS[field], { exact: true });
}

/** Fields of the contact, follow-up, preference and contact-warning dialogs, by their DOM id. */
const CUSTOMER_DIALOG_FIELD_IDS = {
  contactRole: 'contact-role',
  followUpOwner: 'follow-up-owner',
  preferenceChannel: 'preference-channel',
  preferencePurpose: 'preference-purpose',
  preferenceState: 'preference-state',
  contactExceptionReason: 'contact-exception-reason',
} as const;

/** A field of an open customer relationship dialog. */
export function customerDialogField(dialog: Locator, field: keyof typeof CUSTOMER_DIALOG_FIELD_IDS): Locator {
  return dialog.locator(`#${CUSTOMER_DIALOG_FIELD_IDS[field]}`);
}

/** Opens the role suggestions beside the contact dialog's role field and returns their menu items. */
export async function openContactRoleSuggestions(dialog: Locator): Promise<Locator> {
  await dialog.getByRole('button', { name: 'Vorschläge' }).click();
  return dialog.page().getByRole('menu').getByRole('menuitem');
}

export function customerCreateSubmit(page: Page): Locator {
  return customerCreateDialog(page).getByRole('button', { name: CUSTOMER_COPY.addCustomer });
}

export function customerTypeRadio(page: Page, type: ClientType): Locator {
  return customerCreateDialog(page).getByRole('radio', { name: CLIENT_TYPE_LABELS[type], exact: true });
}

/** The work form's customer picker action that creates a customer inline. */
export function inlineCustomerCreateButton(page: Page): Locator {
  return page.getByRole('button', { name: CUSTOMER_COPY.inlineCreate });
}

export function customerSearchField(page: Page): Locator {
  return page.getByLabel(CUSTOMER_COPY.search).filter({ visible: true });
}

/** The pagination navigation of the customer list. */
export function customerListPager(page: Page): Locator {
  return listPager(page, CUSTOMER_COPY.pager);
}

/** The customer detail's title that proves the detail opened. */
export const CUSTOMER_DETAIL_TITLE = CUSTOMER_COPY.detailTitle;

const CUSTOMER_COUNT_NOUN = { one: 'Kunde', many: 'Kunden' } as const;

/** The customer list's result count as it reads: „1 Kunde“ or „2 Kunden“. */
export function customerCountText(count: number): string {
  return `${count} ${count === 1 ? CUSTOMER_COUNT_NOUN.one : CUSTOMER_COUNT_NOUN.many}`;
}

/** The customer list's result count, „1 Kunde“ or „2 Kunden“. */
export function customerCountPattern(count: number): RegExp {
  return new RegExp(`^${count} ${CUSTOMER_COUNT_NOUN.one}(?:n)?$`);
}

/** The visible result count of the customer list, whatever the count; the responsive views duplicate it. */
export function customerCountLabel(page: Page): Locator {
  return page
    .getByText(new RegExp(`^\\d+ ${CUSTOMER_COUNT_NOUN.one}n?$`))
    .filter({ visible: true })
    .first();
}

/** The actions menu button of a customer in the list: its table row, or its card on a phone. */
export function customerRowActionsButton(page: Page, customerName: string): Locator {
  const link = page.getByRole('link', { name: customerName, exact: true });
  const row = listEntry(page, { has: link });
  const phone = confirmed(page.getByRole('group', { name: customerName, exact: true }).filter({ has: link }));
  return row.or(phone).getByRole('button', { name: CUSTOMER_COPY.openActions });
}

/** The delete item of an open customer row menu. */
export function customerRowDeleteItem(page: Page): Locator {
  return page.getByRole('menuitem', { name: CUSTOMER_COPY.rowDelete, exact: true });
}

/** The delete confirmation of a customer, opened from the list's row menu or the detail. */
export function customerDeleteConfirmation(page: Page): Locator {
  return page.getByRole('alertdialog', { name: CUSTOMER_COPY.deleteConfirmTitle });
}

/** The menu with the actions of the whole customer, in the page's header. */
export function customerActionsButton(page: Page): Locator {
  return pageHeader(page).getByRole('button', { name: CUSTOMER_COPY.pageActions, exact: true });
}

export function customerDeleteMenuItem(page: Page): Locator {
  return page.getByRole('menuitem', { name: CUSTOMER_COPY.deleteCustomer });
}

/** „Kunde archivieren“ in the detail page's actions menu. */
export function customerArchiveMenuItem(page: Page): Locator {
  return page.getByRole('menuitem', { name: CUSTOMER_COPY.archiveCustomer });
}

/** „Archivieren“ in the list's row menu (opened by `customerRowActionsButton`). */
export function customerRowArchiveItem(page: Page): Locator {
  return page.getByRole('menuitem', { name: CUSTOMER_COPY.rowArchive, exact: true });
}

/** The archive confirmation of a customer, opened from the list's row menu or the detail. */
export function customerArchiveConfirmation(page: Page): Locator {
  return page.getByRole('alertdialog', { name: CUSTOMER_COPY.archiveConfirmTitle });
}

/** The offer to archive that a refused deletion of a customer with history shows. */
export function customerArchiveInsteadDialog(page: Page): Locator {
  return page.getByRole('alertdialog', { name: CUSTOMER_COPY.archiveInsteadTitle });
}

/** Archives from the offer a refused deletion shows, and waits until the dialog closed. */
export async function archiveInsteadOfDeleting(page: Page): Promise<void> {
  const dialog = customerArchiveInsteadDialog(page);
  await dialog.getByRole('button', { name: CUSTOMER_COPY.archive, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

/** The notice an archived customer's detail page shows above its details. */
export function archivedCustomerNotice(page: Page): Locator {
  return page.getByRole('status').filter({ hasText: CUSTOMER_COPY.archivedNotice });
}

/** Switches the customer list to the archived customers and waits for the URL. */
export async function showArchivedCustomers(page: Page): Promise<void> {
  await page
    .getByRole('tablist', { name: CUSTOMER_COPY.listView })
    .getByRole('tab', { name: CUSTOMER_COPY.archivedView })
    .click();
  await expect(page).toHaveURL(/ansicht=archiviert/);
}

export function addContactButton(page: Page): Locator {
  return page.getByRole('button', { name: CUSTOMER_COPY.addContact });
}

/** The customer number as „Kundendetails“ shows it, beside its label. */
export function customerNumberValue(page: Page): Locator {
  return factRow(customerDetailsRegion(page), CUSTOMER_COPY.customerNumber).getByRole('definition');
}

/** The label and value of one fact in a group of the customer's record. */
function factRow(group: Locator, label: string): Locator {
  return confirmed(group.locator('dl > div')).filter({
    has: group
      .page()
      .getByRole('term')
      // A shortened label („Kundennr.“) stands before the full word that screen readers get.
      .filter({ hasText: new RegExp(`(?:^|\\.)${label}$`) }),
  });
}

/** The pencil of one fact on the customer detail („Name bearbeiten“). It stands beside the fact, not in its editor. */
export function customerFactEditButton(section: Locator, label: string): Locator {
  return section.getByRole('button', { name: `${label} bearbeiten`, exact: true });
}

/** Edits the customer number inline and saves it; the caller asserts the outcome. */
export async function setCustomerNumber(page: Page, value: string): Promise<void> {
  const details = customerDetailsRegion(page);
  await customerFactEditButton(details, CUSTOMER_COPY.customerNumber).click();
  const editor = metadataField(details, CUSTOMER_COPY.customerNumber);
  await editor.getByRole('textbox').fill(value);
  await editor.getByRole('button', { name: SHARED_COPY.action.save, exact: true }).click();
}

/** The „Kontaktvorgaben“ section of the customer detail. */
export function communicationPreferencesRegion(page: Page): Locator {
  return page.getByRole('region', { name: CUSTOMER_COPY.communicationPreferences });
}

/** Opens the dialog that adds one communication preference. */
export function addPreferenceButton(page: Page): Locator {
  return page.getByRole('button', { name: CUSTOMER_COPY.addPreference, exact: true });
}

/** A follow-up's edit, complete or cancel button; its name carries the title. */
export function followUpActionButton(
  scope: Page | Locator,
  title: string,
  action: keyof typeof FOLLOW_UP_ACTIONS,
): Locator {
  return scope.getByRole('button', {
    name: `Nachfassaktion ${title} ${FOLLOW_UP_ACTIONS[action]}`,
    exact: true,
  });
}

/** The follow-up row that offers editing this follow-up. */
export function editableFollowUpRow(page: Page, title: string): Locator {
  return confirmed(
    page.locator('[data-follow-up-id]').filter({ has: followUpActionButton(page, title, 'edit') }),
  );
}

/** The edit item of an open customer menu, in the list or on the detail. */
export function customerRowEditItem(page: Page): Locator {
  return page.getByRole('menuitem', { name: CUSTOMER_COPY.rowEdit, exact: true });
}

/** The customer edit dialog, opened from the list's row menu or the detail. */
export function customerEditDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: CUSTOMER_COPY.editTitle, exact: true });
}

/** „Kundendetails“ in the facts of the customer detail. */
export function customerDetailsRegion(page: Page): Locator {
  return page.getByRole('region', { name: CUSTOMER_COPY.detailTitle, exact: true });
}

/** The customer's „Dokumente“ on its detail: what the office filed or linked to the customer. */
export function customerDocumentsRegion(page: Page): Locator {
  return page.getByRole('region', { name: CUSTOMER_COPY.documentsTitle, exact: true });
}

/** A site's Objektnummer im Altsystem on the customer detail. */
export function customerSiteSourceNumber(page: Page, sourceNumber: string): Locator {
  return confirmed(visibleText(page, `Objektnr. ${sourceNumber}`, true));
}

/** The label of a „Kundendetails“ row, for the shared MetadataSection locators. */
export function customerDetailFieldLabel(field: keyof typeof CUSTOMER_DETAIL_FIELDS): string {
  return CUSTOMER_DETAIL_FIELDS[field];
}

/** The dialog that adds a contact to the customer. */
export function customerContactDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: CUSTOMER_COPY.addContact, exact: true });
}

export function addSiteButton(page: Page): Locator {
  return page.getByRole('button', { name: CUSTOMER_COPY.addSite, exact: true });
}

/** The „Rollen verwalten“ button of the first work site. */
export function siteRolesButton(page: Page): Locator {
  return page.getByRole('button', { name: CUSTOMER_COPY.siteRoles, exact: true }).first();
}

/** The dialog with the owner, Hausverwaltung and Rechnungsempfänger of one work site. */
export function siteRolesDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: CUSTOMER_COPY.siteRolesTitle, exact: true });
}

/** „Konditionen festlegen“ of a customer without Kundenkonditionen. */
export function setConditionsButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Konditionen festlegen', exact: true });
}

/** The dialog that records the customer's first Kundenkonditionen. */
export function conditionsDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Konditionen festlegen', exact: true });
}

/** Opens the customer's Zahlungsbedingungen. */
export function paymentTermsButton(page: Page): Locator {
  return page.getByRole('button', { name: 'Zahlungsbedingungen ändern', exact: true });
}

/** The dialog that sets the customer's own Zahlungsziel and Skonto. */
export function paymentTermsDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Zahlungsbedingungen', exact: true });
}

/** The dialog that adds a work site to the customer. */
export function customerSiteDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: CUSTOMER_COPY.addSite, exact: true });
}

/** Opens the dialog of the customer's general communication settings. */
export function communicationSettingsButton(page: Page): Locator {
  return page.getByRole('button', { name: CUSTOMER_COPY.editCommunicationSettings, exact: true });
}

export function communicationSettingsDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: CUSTOMER_COPY.communicationSettingsTitle, exact: true });
}

export function communicationPreferenceDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: CUSTOMER_COPY.preferenceTitle, exact: true });
}

/** The follow-up section's button that creates a follow-up. */
export function createFollowUpButton(page: Page): Locator {
  return page.getByRole('button', { name: CUSTOMER_COPY.createFollowUp, exact: true });
}

export function followUpDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: CUSTOMER_COPY.createFollowUp, exact: true });
}

/** A contact's phone or e-mail link on the customer detail, named by the number or address it shows. */
export function customerContactLink(page: Page, text: string): Locator {
  return page.getByRole('link', { name: text, exact: true });
}

/** The warning a contact link raises when it conflicts with the customer's contact policy. */
export function contactWarningDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: CUSTOMER_COPY.contactWarningTitle, exact: true });
}

/** The contact warning's button that continues with a reason. */
export function contactWarningContinueButton(dialog: Locator): Locator {
  return dialog.getByRole('button', { name: CUSTOMER_COPY.continueWithReason });
}

/** The warning's note that WerkFlow does not decide legal admissibility. */
export function contactWarningLegalNote(dialog: Locator): Locator {
  return dialog.getByText(CUSTOMER_COPY.contactWarningLegalNote);
}

export async function createCustomer(
  page: Page,
  name: string,
  options?: {
    type?: ClientType;
    address?: string;
    beforeSubmit?: () => void | Promise<void>;
    /**
     * The caller already prepared the page on /kunden (for example after
     * waiting for its own Realtime readiness). A fresh navigation would
     * restart that page's load burst inside a measured window.
     */
    navigate?: boolean;
  },
): Promise<void> {
  if (options?.navigate !== false) await page.goto('/kunden');
  await addCustomerButton(page).click();
  await expect(customerCreateHeading(page)).toBeVisible();
  await page.locator('#client-name').fill(name);
  if (options?.type) {
    await customerTypeRadio(page, options.type).check();
  }
  if (options?.address) await page.locator('#client-address').fill(options.address);
  await options?.beforeSubmit?.();
  await customerCreateSubmit(page).click();
  await expect(page.getByText(CUSTOMER_COPY.created)).toBeVisible();
  // Dialog closes itself after the success flash.
  await expect(customerCreateHeading(page)).toBeHidden({
    timeout: 10_000,
  });
}

export async function openCustomerDetail(page: Page, customerName: string): Promise<void> {
  await page.goto('/kunden');
  const customerRow = confirmed(page.locator('tbody tr:visible')).filter({ hasText: customerName }).first();
  await expect(customerRow).toBeVisible();
  const customerLink = customerRow.getByRole('link', {
    name: customerName,
    exact: true,
  });
  const customerHref = await customerLink.getAttribute('href');
  if (!customerHref?.match(/^\/kunden\/[0-9a-f-]{36}$/)) {
    throw new Error(`openCustomerDetail: invalid customer detail link for ${customerName}`);
  }
  // The customer list can refresh between pointer-down and navigation. Use
  // the verified semantic link target for one deterministic read-only goto.
  await page.goto(customerHref);
  await page.waitForURL(/\/kunden\/[0-9a-f-]{36}$/);
  await expect(visibleText(page, CUSTOMER_COPY.detailTitle)).toBeVisible();
}

/** Opens the detail page of a customer whose id the test seeded. */
export async function openSeededCustomerDetail(page: Page, clientId: string): Promise<void> {
  await page.goto(`/kunden/${clientId}`);
  await expect(visibleText(page, CUSTOMER_COPY.detailTitle)).toBeVisible();
}

export async function addContactOnCustomerDetail(
  page: Page,
  contact: {
    name: string;
    role?: string;
    phone?: string;
    email?: string;
    notes?: string;
    isPrimary?: boolean;
  },
): Promise<void> {
  await addContactButton(page).click();
  await expect(page.getByRole('heading', { name: CUSTOMER_COPY.addContact })).toBeVisible();
  await page.locator('#contact-name').fill(contact.name);
  if (contact.role) await page.locator('#contact-role').fill(contact.role);
  if (contact.phone) await page.locator('#contact-phone').fill(contact.phone);
  if (contact.email) await page.locator('#contact-email').fill(contact.email);
  if (contact.notes) await page.locator('#contact-notes').fill(contact.notes);
  if (contact.isPrimary) {
    const checkbox = page.getByRole('checkbox', {
      name: 'Als Hauptkontakt festlegen',
    });
    if (!(await checkbox.isChecked())) await checkbox.click();
  }
  // The dialog closes and the row shows with the click; the banner confirms
  // the write, and a refusal reopens the dialog instead.
  await expectBannerAfter(page, 'Ansprechpartner gespeichert.', () =>
    page.getByRole('dialog').getByRole('button', { name: SHARED_COPY.action.save }).click(),
  );
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectVisibleAfterSave(page, contact.name);
}

// P1-10: customer relationship timeline, manual follow-ups, and communication
// guidance. These helpers keep Radix interaction details out of the spec.
export async function createFollowUpOnCustomerDetail(
  page: Page,
  input: {
    title: string;
    dueAtLocal: string;
    ownerName?: string;
    note?: string;
    beforeSubmit?: () => void | Promise<void>;
  },
): Promise<void> {
  await page.getByRole('button', { name: 'Nachfassaktion anlegen', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Nachfassaktion anlegen' })).toBeVisible();
  await dialog.locator('#follow-up-title').fill(input.title);
  await typeIntoDateTimeField(dialog, 'follow-up-due', input.dueAtLocal);
  if (input.note) await dialog.locator('#follow-up-note').fill(input.note);
  if (input.ownerName) {
    await selectFromSearchable(page, dialog.locator('#follow-up-owner'), input.ownerName);
  }
  await input.beforeSubmit?.();
  await dialog.getByRole('button', { name: SHARED_COPY.action.save, exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expectVisibleAfterSave(page, input.title);
}

/**
 * Creates a follow-up from the timeline entry that names the source record.
 * The dialog must name the source before the title and due date are filled.
 */
export async function createFollowUpFromTimeline(
  page: Page,
  input: { sourceText: string; sourceLabel: string; title: string; dueAtLocal: string },
): Promise<void> {
  const followUpButton = page.getByRole('button', { name: CUSTOMER_COPY.followUpFromTimeline });
  const sourceRow = customerTimelineEntries(customerTimeline(page.getByRole('main')))
    .filter({ hasText: input.sourceText })
    .filter({ has: followUpButton });
  await sourceRow.getByRole('button', { name: CUSTOMER_COPY.followUpFromTimeline }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(`${CUSTOMER_COPY.followUpSourcePrefix}${input.sourceLabel}`);
  await dialog.locator('#follow-up-title').fill(input.title);
  await typeIntoDateTimeField(dialog, 'follow-up-due', input.dueAtLocal);
  await dialog.getByRole('button', { name: SHARED_COPY.action.save, exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(visibleText(page, input.title)).toBeVisible();
}

export async function completeFollowUpOnCustomerDetail(page: Page, title: string): Promise<void> {
  await followUpActionButton(page, title, 'complete').click();
  await expect(page.getByText(CUSTOMER_TEXT.followUpCompleted)).toBeVisible();
}

export async function configureCustomerCommunicationSettings(
  page: Page,
  input: {
    preferredContactName?: string;
    preferredChannel?: CommunicationChannel;
    doNotContactInstruction?: string;
    contactTimeNote?: string;
    languageNote?: string;
    accessibilityNote?: string;
    sourceNote?: string;
  },
): Promise<void> {
  await page.getByRole('button', { name: 'Allgemein bearbeiten' }).click();
  const dialog = page.getByRole('dialog');
  if (input.preferredContactName) {
    await selectFromSearchable(page, dialog.locator('#preferred-contact'), input.preferredContactName);
  }
  if (input.preferredChannel) {
    await dialog.locator('#preferred-channel').click();
    await page.getByRole('option', { name: CHANNEL_LABELS[input.preferredChannel], exact: true }).click();
  }
  if (input.doNotContactInstruction) {
    await dialog.locator('#dnc-note').fill(input.doNotContactInstruction);
  }
  if (input.contactTimeNote) {
    await dialog.locator('#contact-time').fill(input.contactTimeNote);
  }
  if (input.languageNote) {
    await dialog.locator('#language-note').fill(input.languageNote);
  }
  if (input.accessibilityNote) {
    await dialog.locator('#accessibility-note').fill(input.accessibilityNote);
  }
  if (input.sourceNote) {
    await dialog.locator('#settings-source').fill(input.sourceNote);
  }
  await dialog.getByRole('button', { name: SHARED_COPY.action.save, exact: true }).click();
  await expect(dialog).toHaveCount(0);
  if (input.preferredContactName) {
    await expect(factRow(communicationPreferencesRegion(page), 'Bevorzugter Kontakt')).toContainText(
      input.preferredContactName,
    );
  }
}

export async function setCustomerCommunicationPreference(
  page: Page,
  input: {
    contactName?: string;
    channel: CommunicationChannel;
    state: CommunicationPreferenceState;
    purpose?: CommunicationPurpose;
    sourceNote?: string;
  },
): Promise<void> {
  await addPreferenceButton(page).click();
  const dialog = page.getByRole('dialog');
  if (input.contactName) {
    await selectFromSearchable(page, dialog.locator('#preference-contact'), input.contactName);
  }
  await dialog.locator('#preference-channel').click();
  await page.getByRole('option', { name: CHANNEL_LABELS[input.channel], exact: true }).click();
  await dialog.locator('#preference-state').click();
  await page.getByRole('option', { name: STATE_LABELS[input.state], exact: true }).click();
  if (input.purpose) {
    await dialog.locator('#preference-purpose').click();
    await page.getByRole('option', { name: PURPOSE_LABELS[input.purpose], exact: true }).click();
  }
  if (input.sourceNote) {
    await dialog.locator('#preference-source').fill(input.sourceNote);
  }
  await dialog.getByRole('button', { name: SHARED_COPY.action.save, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

export async function proceedThroughContactWarning(
  page: Page,
  contactHrefText: string,
  reason: string,
): Promise<void> {
  await page.getByRole('link', { name: contactHrefText, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Kontaktvorgabe prüfen' })).toBeVisible();
  await dialog.locator('#contact-exception-reason').fill(reason);
  // Chromium keeps the page open when no external tel:/mailto: handler is
  // registered; the database assertion proves the exception write.
  await contactWarningContinueButton(dialog).click();
}

export async function addSiteOnCustomerDetail(
  page: Page,
  site: {
    name: string;
    street?: string;
    postalCode?: string;
    city?: string;
    accessNotes?: string;
    notes?: string;
    primaryContactName?: string;
    isPrimary?: boolean;
  },
): Promise<void> {
  await page.getByRole('button', { name: 'Einsatzort hinzufügen' }).click();
  await expect(page.getByRole('heading', { name: 'Einsatzort hinzufügen' })).toBeVisible();
  await page.locator('#site-name').fill(site.name);
  if (site.street) await page.locator('#site-street').fill(site.street);
  if (site.postalCode) await page.locator('#site-postal-code').fill(site.postalCode);
  if (site.city) await page.locator('#site-city').fill(site.city);
  if (site.accessNotes) await page.locator('#site-access-notes').fill(site.accessNotes);
  if (site.notes) await page.locator('#site-notes').fill(site.notes);
  if (site.primaryContactName) {
    await selectFromSearchable(page, page.locator('#site-primary-contact'), site.primaryContactName);
  }
  if (site.isPrimary) {
    const checkbox = page.getByRole('checkbox', {
      name: 'Als Hauptstandort festlegen',
    });
    if (!(await checkbox.isChecked())) await checkbox.click();
  }
  // The dialog closes and the row shows with the click; the banner confirms
  // the write, and a refusal reopens the dialog instead.
  await expectBannerAfter(page, 'Einsatzort gespeichert.', () =>
    page.getByRole('dialog').getByRole('button', { name: SHARED_COPY.action.save }).click(),
  );
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectVisibleAfterSave(page, site.name);
}

/** The customer's relations: their group on the page, and the name their row actions carry. */
const CUSTOMER_RELATIONS = {
  contact: { group: 'Ansprechpartner', name: 'Ansprechpartner' },
  site: { group: 'Einsatzorte', name: 'Einsatzort' },
} as const;

type CustomerRelation = keyof typeof CUSTOMER_RELATIONS;

function customerRelationGroup(page: Page, relation: CustomerRelation): Locator {
  return page.getByRole('region', { name: CUSTOMER_RELATIONS[relation].group, exact: true });
}

/** The edit button of the active contact or site with exactly this name. */
function editRelationButton(page: Page, relation: CustomerRelation, name: string): Locator {
  const exactName = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
  return confirmed(customerRelationGroup(page, relation).getByRole('listitem'))
    .filter({ has: page.locator('div > p').filter({ hasText: exactName }) })
    .getByRole('button', { name: `${CUSTOMER_RELATIONS[relation].name} bearbeiten`, exact: true });
}

/** The restore button of the archived contact or site, after opening the group's archive. */
async function restoreRelationButton(page: Page, relation: CustomerRelation, name: string): Promise<Locator> {
  const group = customerRelationGroup(page, relation);
  const archive = group.getByRole('button', { name: /^Archiviert \(\d+\)$/ });
  await expect(archive).toBeVisible();
  if ((await archive.getAttribute('aria-expanded')) === 'false') await archive.click();
  return confirmed(group.getByRole('listitem'))
    .filter({ hasText: name })
    .getByRole('button', { name: `${CUSTOMER_RELATIONS[relation].name} wiederherstellen`, exact: true });
}

/** Archives a contact or a site from its edit dialog. */
export async function archiveCustomerRelation(
  page: Page,
  relation: CustomerRelation,
  name: string,
): Promise<void> {
  await editRelationButton(page, relation, name).click();
  const dialog = page.getByRole('dialog', { name: `${CUSTOMER_RELATIONS[relation].name} bearbeiten` });
  await dialog.getByRole('button', { name: CUSTOMER_COPY.archive, exact: true }).click();
  await expect(dialog).toHaveCount(0);
  // The row moves with the click and stays disabled until the refreshed
  // relations arrive; a refusal moves it back.
  await expect(await restoreRelationButton(page, relation, name)).toBeEnabled();
}

export async function restoreCustomerRelation(
  page: Page,
  relation: CustomerRelation,
  name: string,
): Promise<void> {
  await (await restoreRelationButton(page, relation, name)).click();
  // Enabled, not only visible: the row moves with the click and stays
  // disabled until the refreshed relations arrive.
  await expect(editRelationButton(page, relation, name)).toBeEnabled();
}

export async function adoptCustomerAddressAsSite(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Adresse als Einsatzort übernehmen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Einsatzort hinzufügen' })).toBeVisible();
  await expectBannerAfter(page, 'Einsatzort gespeichert.', () =>
    dialog.getByRole('button', { name: SHARED_COPY.action.save, exact: true }).click(),
  );
  await expect(dialog).toHaveCount(0);
  await expectVisibleAfterSave(page, CUSTOMER_TEXT.primarySite);
}

export async function editSiteStreetOnCustomerDetail(
  page: Page,
  siteName: string,
  newStreet: string,
): Promise<void> {
  await editRelationButton(page, 'site', siteName).click();
  await expect(page.getByRole('heading', { name: 'Einsatzort bearbeiten' })).toBeVisible();
  await page.locator('#site-street').fill(newStreet);
  // The dialog closes and the row shows with the click; the banner confirms
  // the write, and a refusal reopens the dialog instead.
  await expectBannerAfter(page, 'Einsatzort gespeichert.', () =>
    page.getByRole('dialog').getByRole('button', { name: SHARED_COPY.action.save }).click(),
  );
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectVisibleAfterSave(page, newStreet);
}

export async function searchCustomers(page: Page, query: string): Promise<void> {
  await page.goto('/kunden');
  await customerSearchField(page).fill(query);
}

// ---------------------------------------------------------------------------
// P1-10: the relationship timeline, the follow-up section and the contact
// warning on the customer detail.

const TIMELINE_FACTS = {
  customerCreated: 'Kunde angelegt',
  contactCreated: 'Ansprechpartner angelegt',
  siteCreated: 'Einsatzort angelegt',
} as const;

const TIMELINE_FILTERS = { work: 'Arbeit', documents: 'Dokumente', internal: 'Intern' } as const;

const CONTACT_WARNING_REASONS = {
  doNotContact: /Nicht-kontaktieren-Hinweis/,
  otherContact: /anderer Ansprechpartner/,
  channelForbidden: /Kontaktweg.*nicht erlaubt/,
} as const;

const TIMELINE_COPY = { sourceLink: 'Quelle öffnen', followUps: 'Nachfassaktionen' } as const;

/** The customer's relationship timeline inside its owner (`main`). */
export function customerTimeline(scope: Locator): Locator {
  return scope.getByTestId('customer-timeline');
}

/** Proves no copy of the timeline in the DOM shows this text. */
export async function expectCustomerTimelineWithout(page: Page, text: string): Promise<void> {
  await expect(page.getByTestId('customer-timeline').getByText(text)).toHaveCount(0);
}

/** A fact the timeline records for the customer itself. */
export function customerTimelineFact(timeline: Locator, fact: keyof typeof TIMELINE_FACTS): Locator {
  return timeline.getByText(TIMELINE_FACTS[fact]);
}

/** Every timeline entry, each carrying its deduplication key. */
export function customerTimelineEntries(timeline: Locator): Locator {
  return confirmed(timeline.locator('[data-timeline-key]'));
}

/** The timeline entry that names this record. */
export function customerTimelineEntry(timeline: Locator, text: string): Locator {
  return customerTimelineEntries(timeline).filter({ hasText: text });
}

/** The source links of the timeline or of one entry. */
export function timelineSourceLinks(scope: Locator): Locator {
  return scope.getByRole('link', { name: TIMELINE_COPY.sourceLink });
}

/** A tab that filters the timeline. */
export function customerTimelineFilter(page: Page, filter: keyof typeof TIMELINE_FILTERS): Locator {
  return page.getByRole('tab', { name: TIMELINE_FILTERS[filter], exact: true });
}

/** A follow-up row in the customer's Nachfassaktionen section. */
export function followUpRow(page: Page, title: string): Locator {
  return confirmed(
    page
      .getByRole('region', { name: TIMELINE_COPY.followUps })
      .locator('[data-follow-up-id]')
      .filter({ hasText: title }),
  );
}

/** The visible „Nicht erlaubt“ state of a communication preference. */
export function forbiddenPreferenceState(page: Page): Locator {
  return visibleText(page, STATE_LABELS.disallowed);
}

/** One reason the contact warning dialog names before a contact. */
export function contactWarningReason(dialog: Locator, reason: keyof typeof CONTACT_WARNING_REASONS): Locator {
  return dialog.getByText(CONTACT_WARNING_REASONS[reason]);
}
