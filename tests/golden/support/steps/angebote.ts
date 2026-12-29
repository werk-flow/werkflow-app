import { expect, type Locator, type Page } from '@playwright/test';
import { confirmed, escapeRegExp, expectBannerAfter, expectGone, selectFromSearchable } from './shared';

// Copy and structure of the Angebote area (components/angebote/).

const LEISTUNGEN_COPY = {
  createLeistung: 'Leistung anlegen',
  rowActions: 'Aktionen öffnen',
} as const;

const LEISTUNG_ROW_ACTIONS = {
  prices: 'Preise',
  edit: 'Bearbeiten',
  archive: 'Archivieren',
  restore: 'Wiederherstellen',
} as const;

/** The Leistung dialogs, each named by its heading. */
const LEISTUNG_DIALOGS = {
  create: 'Leistung anlegen',
  edit: 'Leistung bearbeiten',
} as const;

/** The header button „Textbaustein anlegen“. */
export function createTextBlockButton(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: 'Textbaustein anlegen', exact: true });
}

/** The dialog „Textbaustein anlegen“ as an open layer. */
export function textBlockDialogLayer(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Textbaustein anlegen', exact: true });
}

/** „Textbaustein einfügen“ beside a field, named by the field it fills. */
export function textBlockPicker(
  page: Page,
  field: 'Einleitung' | 'Schluss' | 'Beschreibung von Position 1.1',
): Locator {
  const name =
    field === 'Einleitung'
      ? 'Textbaustein in die Einleitung einfügen'
      : field === 'Schluss'
        ? 'Textbaustein in den Schluss einfügen'
        : `Textbaustein in die ${field} einfügen`;
  return page.getByRole('combobox', { name, exact: true });
}

/** The header button „Leistungspaket anlegen“. */
export function createPackageButton(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: 'Leistungspaket anlegen', exact: true });
}

/** The Leistungspaket dialog as an open layer, named by its title. */
export function packageDialogLayer(page: Page, dialog: 'create' | 'edit'): Locator {
  const name = dialog === 'create' ? 'Leistungspaket anlegen' : 'Leistungspaket bearbeiten';
  return page.getByRole('dialog', { name, exact: true });
}

/** The header button „Leistung anlegen“. */
export function createLeistungButton(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: LEISTUNGEN_COPY.createLeistung, exact: true });
}

/** A Leistung dialog as an open layer, named by its title. */
export function leistungDialogLayer(page: Page, dialog: keyof typeof LEISTUNG_DIALOGS): Locator {
  return page.getByRole('dialog', { name: LEISTUNG_DIALOGS[dialog], exact: true });
}

/** The open price dialog of a Leistung („Preise von „…““). */
export function leistungPriceDialogLayer(page: Page): Locator {
  return page.getByRole('dialog', { name: /^Preise von „/ });
}

/** The visible row of the Leistung named `name`; a phone's row and its menu are one named group. */
export function leistungRow(page: Page, name: string): Locator {
  const main = page.getByRole('main');
  return confirmed(
    main
      .getByRole('row')
      .filter({ has: page.getByText(name, { exact: true }), visible: true })
      .or(main.getByRole('group', { name, exact: true })),
  );
}

export function leistungRowActionsButton(row: Locator): Locator {
  return row.getByRole('button', { name: LEISTUNGEN_COPY.rowActions, exact: true });
}

/** One item of the open row menu. */
export function leistungRowActionItem(page: Page, action: keyof typeof LEISTUNG_ROW_ACTIONS): Locator {
  return page.getByRole('menuitem', { name: LEISTUNG_ROW_ACTIONS[action], exact: true });
}

// An offer's page (components/angebote/): „Angebot anlegen“, the editor „Titel und Positionen“,
// „Vorschau“ with „Als gesendet festhalten“, „Bearbeiten“ of a sent offer, „Annahme erfassen“,
// „Gesendete Revisionen“ and „Entscheidung des Kunden“ with its Auftragsumfang.
const OFFER_COPY = {
  create: 'Angebot anlegen',
  title: 'Titel',
  customer: 'Kunde',
  editor: 'Titel und Positionen',
  addTitel: 'Titel hinzufügen',
  addPosition: 'Position',
  name: 'Bezeichnung',
  quantity: 'Menge',
  unit: 'Einheit',
  price: 'Einzelpreis netto',
  save: 'Speichern',
  saved: 'Positionen gespeichert.',
  preview: 'Vorschau',
  channel: 'Gesendet per',
  record: 'Als gesendet festhalten',
  revisions: 'Gesendete Revisionen',
  edit: 'Bearbeiten',
  accept: 'Annahme erfassen',
  acceptedBy: 'Angenommen von',
  acceptedVia: 'Angenommen per',
  decision: 'Entscheidung des Kunden',
  accepted: (revision: number, name: string) => `Revision ${revision} angenommen von ${name}`,
  replacedBy: (revision: number) => `Ersetzt durch Revision ${revision}`,
  recipient: (name: string) => `An ${name}`,
  forCustomer: (name: string) => `für ${name}`,
  bedarf: 'Bedarfsposition',
  insteadOf: (number: string) => `Statt ${number}`,
} as const;

/** A priced Position as the office types it: the unit by its label, amounts in German notation. */
export type TypedOfferPosition = { name: string; quantity: string; unit: string; price: string };

/** „Angebot anlegen“ from the offer list: the title and the customer; waits for the new offer's page. */
export async function createOfferInDialog(page: Page, title: string, customer: string): Promise<void> {
  await page.getByRole('main').getByRole('button', { name: OFFER_COPY.create, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: OFFER_COPY.create, exact: true });
  await dialog.getByRole('textbox', { name: OFFER_COPY.title, exact: true }).fill(title);
  await selectFromSearchable(page, dialog.getByRole('combobox', { name: OFFER_COPY.customer }), customer);
  await dialog.getByRole('button', { name: OFFER_COPY.create, exact: true }).click();
  await expect(page).toHaveURL(/\/angebote\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole('main').getByRole('heading', { level: 2, name: title, exact: true }),
  ).toBeVisible();
}

/** The editor „Titel und Positionen“ of a draft. */
export function offerEditor(page: Page): Locator {
  return page.getByRole('form', { name: OFFER_COPY.editor });
}

/** The Titel `number` of the editor, with its Positionen. */
function offerSection(page: Page, number: number): Locator {
  return confirmed(
    offerEditor(page)
      .getByRole('listitem')
      .filter({ has: page.getByRole('textbox', { name: `${OFFER_COPY.title} ${number}`, exact: true }) }),
  );
}

/** A Position of the editor by its printed number, such as „2.1“. */
function offerEditorPosition(page: Page, number: string): Locator {
  return confirmed(offerEditor(page).getByRole('listitem', { name: `Position ${number}`, exact: true }));
}

/** „Titel hinzufügen“, named `title`; it becomes Titel `number`. */
export async function addOfferTitel(page: Page, number: number, title: string): Promise<void> {
  await offerEditor(page).getByRole('button', { name: OFFER_COPY.addTitel, exact: true }).click();
  await offerEditor(page)
    .getByRole('textbox', { name: `${OFFER_COPY.title} ${number}`, exact: true })
    .fill(title);
}

/** „Position“ under Titel `section`, typed by hand; it becomes Position `number`. */
export async function addOfferPosition(
  page: Page,
  section: number,
  number: string,
  position: TypedOfferPosition,
): Promise<void> {
  await offerSection(page, section)
    .getByRole('button', { name: OFFER_COPY.addPosition, exact: true })
    .click();
  const fields = offerEditorPosition(page, number);
  await fields.getByRole('textbox', { name: OFFER_COPY.name }).fill(position.name);
  await fields.getByRole('textbox', { name: OFFER_COPY.quantity }).fill(position.quantity);
  await selectFromSearchable(page, fields.getByRole('combobox', { name: OFFER_COPY.unit }), position.unit);
  await fields.getByRole('textbox', { name: OFFER_COPY.price }).fill(position.price);
}

/** Changes the quantity of Position `number`. */
export async function changeOfferQuantity(page: Page, number: string, quantity: string): Promise<void> {
  await offerEditorPosition(page, number).getByRole('textbox', { name: OFFER_COPY.quantity }).fill(quantity);
}

/** Types the net unit price of Position `number`, in German notation. */
export async function changeOfferPrice(page: Page, number: string, price: string): Promise<void> {
  await offerEditorPosition(page, number).getByRole('textbox', { name: OFFER_COPY.price }).fill(price);
}

/** „Speichern“ of the editor; waits for its confirmation. */
export async function saveOfferContent(page: Page): Promise<void> {
  await expectBannerAfter(page, OFFER_COPY.saved, () =>
    offerEditor(page).getByRole('button', { name: OFFER_COPY.save, exact: true }).click(),
  );
}

/**
 * „Vorschau“ of the saved draft: once its PDF shows, „Als gesendet festhalten“ through `channel`
 * records it as revision `revision`.
 */
export async function recordOfferSent(page: Page, revision: number, channel: string): Promise<void> {
  await page.getByRole('main').getByRole('button', { name: OFFER_COPY.preview, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: new RegExp(`^${OFFER_COPY.preview} `) });
  await expect(dialog.locator('iframe')).toHaveAttribute('src', /^blob:/);
  await dialog.getByRole('combobox', { name: OFFER_COPY.channel }).click();
  await page.getByRole('option', { name: channel, exact: true }).click();
  await expectBannerAfter(page, new RegExp(`als gesendet festgehalten \\(Revision ${revision}\\)`), () =>
    dialog.getByRole('button', { name: OFFER_COPY.record, exact: true }).click(),
  );
  await expectGone(dialog);
}

/** „Bearbeiten“ of a sent offer, confirmed: the draft of revision `next` opens. */
export async function startOfferRevision(page: Page, next: number): Promise<void> {
  await page.getByRole('main').getByRole('button', { name: OFFER_COPY.edit, exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: `Revision ${next} bearbeiten?` });
  await expectBannerAfter(page, new RegExp(`^Revision ${next} von .* ist als Entwurf angelegt\\.$`), () =>
    dialog.getByRole('button', { name: `Revision ${next} bearbeiten`, exact: true }).click(),
  );
  await expect(offerEditor(page)).toBeVisible();
}

/** „Gesendete Revisionen“ of the offer page. */
function offerRevisions(page: Page): Locator {
  return page.getByRole('main').getByRole('region', { name: OFFER_COPY.revisions, exact: true });
}

/** One sent revision of the list, by its number. */
export function offerRevision(page: Page, revision: number): Locator {
  return confirmed(
    offerRevisions(page)
      .getByRole('listitem')
      .filter({ hasText: new RegExp(`^Revision ${revision}(?!\\d)`) }),
  );
}

/**
 * „Annahme erfassen“ of revision `revision`: who accepted and how, and the chosen Bedarfs- and
 * Alternativpositionen by their printed numbers. Before it records, the dialog shows the
 * Auftragsumfang's totals `totals` („<net> netto, <gross> brutto“).
 */
export async function recordOfferAcceptance(
  page: Page,
  input: {
    revision: number;
    acceptedBy: string;
    channel: string;
    options: readonly string[];
    totals: string;
  },
): Promise<void> {
  await acceptOfferButton(page).click();
  const dialog = page.getByRole('dialog', { name: `Annahme von Revision ${input.revision} erfassen` });
  await dialog.getByRole('textbox', { name: OFFER_COPY.acceptedBy }).fill(input.acceptedBy);
  await dialog.getByRole('combobox', { name: OFFER_COPY.acceptedVia }).click();
  await page.getByRole('option', { name: input.channel, exact: true }).click();
  for (const option of input.options) {
    await dialog.getByRole('checkbox', { name: new RegExp(`^${escapeRegExp(option)} `) }).check();
  }
  await expect(dialog.getByText(`Auftragsumfang: ${input.totals}`, { exact: true })).toBeVisible();
  await expectBannerAfter(page, /^Die Annahme von .* ist erfasst\.$/, () =>
    dialog.getByRole('button', { name: OFFER_COPY.accept, exact: true }).click(),
  );
  await expectGone(dialog);
}

/** „Entscheidung des Kunden“ with the standing Annahme and its Auftragsumfang. */
export function offerDecision(page: Page): Locator {
  return page.getByRole('main').getByRole('region', { name: OFFER_COPY.decision, exact: true });
}

/** A line of the Auftragsumfang, by its number and name, as one list item. */
export function acceptedScopeLine(decision: Locator, text: string): Locator {
  return confirmed(decision.getByRole('listitem').filter({ hasText: text }));
}

/** The standing Annahme's headline: who accepted revision `revision`. */
export function acceptanceHeadline(decision: Locator, revision: number, acceptedBy: string): Locator {
  return decision.getByText(OFFER_COPY.accepted(revision, acceptedBy));
}

/** The mark of a chosen option in the Auftragsumfang: a Bedarfsposition, or one in place of `replaces`. */
export function chosenOptionMark(line: Locator, option: { replaces: string } | 'bedarf'): Locator {
  return line.getByText(option === 'bedarf' ? OFFER_COPY.bedarf : OFFER_COPY.insteadOf(option.replaces), {
    exact: true,
  });
}

/** A sent revision's mark that revision `next` replaced it. */
export function revisionReplacedMark(revision: Locator, next: number): Locator {
  return revision.getByText(OFFER_COPY.replacedBy(next), { exact: true });
}

/** A sent revision's recipient as it was when sent. */
export function revisionRecipient(revision: Locator, name: string): Locator {
  return revision.getByText(new RegExp(`^${escapeRegExp(OFFER_COPY.recipient(name))} ·`));
}

/** „Annahme erfassen“ of the offer page; gone once the offer is decided. */
export function acceptOfferButton(page: Page): Locator {
  return page.getByRole('main').getByRole('button', { name: OFFER_COPY.accept, exact: true });
}

/** The offer header's customer, which follows the customer's current name. */
export function offerHeaderCustomer(page: Page, name: string): Locator {
  return page.getByRole('main').getByText(new RegExp(`· ${escapeRegExp(OFFER_COPY.forCustomer(name))}$`));
}
