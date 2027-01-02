import { creditOpener } from '../incoming-credit';
import { seedOpenPair } from '../../../golden/support/db/open-items';
import { openAccountingHandover } from '../accounting-handover-fixture';
import { pressKey } from '../../../golden/support/steps/interaction';
import { nextSupplierRegistration, offerDuplicate, uploadInvoices, uploadLayer } from '../invoice-steps';
import { expect, type Locator, type Page } from '@playwright/test';
import type { DialogOpenerId } from '../../../../lib/testing/selection/dialog-inventory';
import { randomUUID } from 'node:crypto';
import { assignedIncomingRecord } from '../assigned-incoming-record';
import { seedArticleWithTerms, seedBookedImportBatch } from '../../../golden/support/db/inventory';
import {
  createItemButton,
  createLocationButton,
  csvImportButtonOf,
  inventoryRareActionsButton,
  openInventoryRareAction,
  csvImportFileButton,
  csvImportRepeatChecked,
  inventoryImportFileInput,
  inventoryDialogLayer,
  inventoryItemRow,
  inventoryRowActionItem,
  inventoryRowActionsButton,
  itemDialogPicker,
  itemDialogPickerCreateAction,
  materialLineMenuButton,
  materialPlanButton,
  materialPlanLayer,
  openMaterialLineCommand,
} from '../../../golden/support/steps/inventory';
import { confirmed, openMenuItem } from '../../../golden/support/steps/shared';
import { createAdminClient } from '../../../golden/support/db/shared';
import { seedProject } from '../../../golden/support/db/work';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { seedLeistung } from '../../../golden/support/db/price-catalog';
import {
  createLeistungButton,
  createPackageButton,
  createTextBlockButton,
  textBlockDialogLayer,
  packageDialogLayer,
  leistungDialogLayer,
  leistungPriceDialogLayer,
  leistungRow,
  leistungRowActionItem,
  leistungRowActionsButton,
} from '../../../golden/support/steps/angebote';
import { worldName } from '../../../../lib/testing/seed-world-plan';
import type { DialogOpener } from '../dialog-opener';
import { surfaceFixture, type SurfaceContext } from '../surface-fixtures';
import { invoiceDeliverySeed, parseDeliverySeed } from '../invoice-delivery-fixtures';
import { offerDeliverySeed, parseOfferDeliverySeed } from '../offer-delivery-fixtures';
import { prepareLayoutDetails } from '../layout-fixtures';
import {
  invoiceActionsMenu,
  invoiceCancelReturn,
  invoiceCancelTrigger,
  paymentCopy,
  supplierPaymentCopy,
} from '../invoice-steps';
import { invoiceChainSeed, invoiceReleaseSeed, parseInvoiceChain } from '../invoice-chain-fixtures';
import { setInvoiceReleaseRequiredDirectly } from '../../../golden/support/db/invoices';
import { seedRevisedOffer } from '../../../golden/support/db/offer-revisions';
import { seedDecidedOffer, type OfferDecisionStage } from '../../../golden/support/db/offer-decisions';
import type { TestWorld } from '../../../golden/support/world';

const invoiceMenu = ({ page }: SurfaceContext) =>
  page.getByRole('main').getByRole('button', { name: 'Weitere Aktionen', exact: true });

function incomingReasonOpener(label: string, title: string, reopen = false): DialogOpener {
  return {
    trigger: async (context) => {
      const { page, world } = context;
      if (reopen) {
        // A separate refused scan keeps the company's shared structured invoice untouched.
        const id = await surfaceFixture(world, 'commercial.incoming-rejected', async () => {
          await page.goto('/rechnungen/eingang');
          const [registered] = await Promise.all([
            nextSupplierRegistration(page, world.orgId),
            uploadInvoices(page, ['Abgelehnt.xml']),
          ]);
          const invoice = registered.supplier_invoice_id;
          const { error } = await createAdminClient().rpc('decide_supplier_invoice', {
            p_actor_id: world.users.admin.id,
            p_organization_id: world.orgId,
            p_supplier_invoice_id: invoice,
            p_expected_version: 1,
            p_attempt_key: randomUUID(),
            p_decision: 'reject',
            p_reason: 'Nicht bestellt',
          });
          if (error) throw error;
          return invoice;
        });
        await page.goto('/rechnungen/eingang/' + id);
      } else return page.getByRole('button', { name: label, exact: true });
      return openMenuItem(invoiceMenu(context), page.getByRole('menuitem', { name: label, exact: true }));
    },
    ...(reopen && { returnFocus: invoiceMenu }),
    layer: (page) => page.getByRole('dialog', { name: title, exact: true }),
  };
}

type ItemDialogPicker = Parameters<typeof itemDialogPicker>[1];

/** An issued invoice that was never sent, opened unless it is the page already, and its „Versand“ action. */
async function invoiceDeliveryButton(
  { page, world }: SurfaceContext,
  name: 'Per E-Mail senden' | 'Als manuell versendet markieren',
): Promise<Locator> {
  const seed = invoiceDeliverySeed(world, 'fresh');
  const { id } = parseDeliverySeed(await surfaceFixture(world, seed.name, seed.create));
  if (!page.url().endsWith(`/rechnungen/${id}`)) await page.goto(`/rechnungen/${id}`);
  return page.getByRole('main').getByRole('button', { name, exact: true });
}

/**
 * The newest revision's „Versenden“ on the open offer, as on a sent offer an
 * acceptance set opened; else on the world's offer sent twice.
 */
async function offerDeliveryButton({ page, world }: SurfaceContext): Promise<Locator> {
  const button = page.getByRole('main').getByRole('button', { name: 'Versenden', exact: true });
  if (/\/angebote\/[0-9a-f-]{36}$/.test(page.url()) && (await button.count()) === 1) return button;
  const seed = offerDeliverySeed(world, 'fresh');
  const { id } = parseOfferDeliverySeed(await surfaceFixture(world, seed.name, seed.create));
  await page.goto(`/angebote/${id}`);
  return button;
}

function offerDeliveryLayer(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Angebot versenden', exact: true });
}

/** The world's draft, opened unless it is the page already. */
async function openDraftInvoice({ page, world }: SurfaceContext): Promise<void> {
  const { invoiceId } = await prepareLayoutDetails(world);
  if (!page.url().endsWith(`/rechnungen/${invoiceId}`)) await page.goto(`/rechnungen/${invoiceId}`);
}

/** The world's issued invoice, opened unless it is the page already. */
function paymentMenu(page: Page) {
  return page
    .getByRole('region', { name: paymentCopy.history, exact: true })
    .getByRole('button', { name: paymentCopy.menu });
}
async function openIssuedInvoice(
  page: Page,
  world: TestWorld,
  state: 'issued' | 'paid' = 'issued',
): Promise<void> {
  const seed = invoiceChainSeed(world, state);
  const { originalId } = parseInvoiceChain(await surfaceFixture(world, seed.name, seed.create));
  if (!page.url().endsWith(`/rechnungen/${originalId}`)) await page.goto(`/rechnungen/${originalId}`);
}

/**
 * A button of the world's draft that waits for release. The setting is on
 * only while the page renders, so the world's other seeds still issue as Büro.
 */
async function releaseInvoiceButton({ page, world }: SurfaceContext, name: 'Freigeben' | 'Zurückgeben') {
  const seed = invoiceReleaseSeed(world);
  const id = await surfaceFixture(world, seed.name, seed.create);
  await setInvoiceReleaseRequiredDirectly(world.orgId, true);
  try {
    await page.goto(`/rechnungen/${id}`);
    const button = page.getByRole('main').getByRole('button', { name, exact: true });
    await expect(button).toBeVisible();
    return button;
  } finally {
    await setInvoiceReleaseRequiredDirectly(world.orgId, false);
  }
}

function itemCreateLayer(page: Page): Locator {
  return inventoryDialogLayer(page, 'createItem');
}

/** Opens „Artikel anlegen“, then the picker, and returns the picker's create action. */
async function itemPickerCreateAction({ page }: SurfaceContext, picker: ItemDialogPicker): Promise<Locator> {
  await createItemButton(page).click();
  const dialog = itemCreateLayer(page);
  await expect(dialog).toBeVisible();
  await itemDialogPicker(dialog, picker).click();
  return itemDialogPickerCreateAction(page, picker);
}

/** The menu button of the world's seeded inventory item: in its row, or on its card on a phone. */
function seededItemActionsButton({ page, world }: SurfaceContext): Locator {
  return inventoryRowActionsButton(inventoryItemRow(page, world.inventory.itemName));
}

function importLayer(page: Page): Locator {
  return inventoryDialogLayer(page, 'importCsv');
}

/**
 * A synthetic file whose headers the dialog maps by itself: a new article, a
 * second row of the same Artikelnummer in another unit, and a row with a unit
 * outside the list. A fresh suffix keeps each file new to the repeat check.
 */
function importFile(rows: 'mixed' | 'header-only') {
  const suffix = randomUUID().slice(0, 8);
  const header = 'Artikelname;Artikelnummer;Lager;Bestand;Einheit';
  const lines =
    rows === 'header-only'
      ? [header]
      : [
          header,
          `Kupferrohr 15 mm;NR-${suffix};Hauptlager Nord;25;Meter`,
          `Kupferrohr 15 mm Stange;NR-${suffix};Hauptlager Nord;5;Stück`,
          `Pressfitting 15 mm;PF-${suffix};Hauptlager Nord;40;Stk`,
          `Dichtband;DB-${suffix};Hauptlager Nord;3;Fass`,
        ];
  return { name: `nordrohr-${suffix}.csv`, mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) };
}

/** Opens the import dialog and chooses the file; returns the open dialog. */
async function importWithFile(page: Page, file: ReturnType<typeof importFile>): Promise<Locator> {
  await (await openInventoryRareAction(page, 'importCsv')).click();
  const dialog = importLayer(page);
  await expect(dialog).toBeVisible();
  await inventoryImportFileInput(dialog).setInputFiles(file);
  return dialog;
}

function seededArticleName(context: SurfaceContext): string {
  return worldName('Mehrschichtverbundrohr 16 mm', context.world.runId);
}

/** One article with two suppliers and a price history, and the catalog narrowed to it. */
async function prepareSeededArticle(context: SurfaceContext): Promise<void> {
  const { world, page } = context;
  const name = seededArticleName(context);
  await surfaceFixture(world, 'inventory.article-terms', () =>
    seedArticleWithTerms({ orgId: world.orgId, actorId: world.users.admin.id, name }),
  );
  await page.goto(`/inventar?search=${encodeURIComponent(name)}`);
}

/** The seeded article's „Artikel bearbeiten“, open. */
async function openSeededArticle(context: SurfaceContext): Promise<Locator> {
  const { page } = context;
  await prepareSeededArticle(context);
  const editItem = await openMenuItem(
    seededArticleActionsButton(context),
    inventoryRowActionItem(page, 'edit'),
  );
  await editItem.click();
  const dialog = editItemLayer(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

function seededArticleActionsButton(context: SurfaceContext): Locator {
  return inventoryRowActionsButton(inventoryItemRow(context.page, seededArticleName(context)));
}

function editItemLayer(page: Page): Locator {
  return inventoryDialogLayer(page, 'editItem');
}

/** The open article dialog on one of its tabs, for the tab's own capture. */
async function articleTab(context: SurfaceContext, tab: 'Lieferanten' | 'Preise'): Promise<Locator> {
  const dialog = await openSeededArticle(context);
  return dialog.getByRole('tab', { name: tab, exact: true });
}

/** A button of one supplier's row in the article dialog's „Lieferanten“. */
function supplierRowButton(dialog: Locator, supplier: string, action: 'Bearbeiten' | 'Entfernen'): Locator {
  return confirmed(dialog.getByRole('listitem').filter({ hasText: supplier })).getByRole('button', {
    name: action,
    exact: true,
  });
}

/** Each state of the import dialog opens from the step button that leads to it; Escape returns to „Weitere Aktionen“. */
const importStateReturnFocus = ({ page }: SurfaceContext) => inventoryRareActionsButton(page);

export const INVENTORY_OPENERS = {
  'inventory.create-location': {
    trigger: (context) => itemPickerCreateAction(context, 'location'),
    layer: (page) => inventoryDialogLayer(page, 'quickCreateLocation'),
    returnFocus: ({ page }) => itemDialogPicker(itemCreateLayer(page), 'location'),
    parents: (page) => [itemCreateLayer(page)],
  },
  'inventory.create-supplier': {
    trigger: (context) => itemPickerCreateAction(context, 'supplier'),
    layer: (page) => inventoryDialogLayer(page, 'quickCreateSupplier'),
    returnFocus: ({ page }) => itemDialogPicker(itemCreateLayer(page), 'supplier'),
    parents: (page) => [itemCreateLayer(page)],
  },
  'inventory.wholesaler-import': {
    trigger: ({ page }) => openInventoryRareAction(page, 'importWholesaler'),
    layer: (page) => inventoryDialogLayer(page, 'importWholesaler'),
    returnFocus: importStateReturnFocus,
  },
  'inventory.omd-refresh': {
    trigger: ({ page }) => openInventoryRareAction(page, 'prices'),
    layer: (page) => page.getByRole('dialog', { name: 'Preise vom Großhandel holen', exact: true }),
    returnFocus: importStateReturnFocus,
  },
  'inventory.import': {
    trigger: ({ page }) => openInventoryRareAction(page, 'importCsv'),
    layer: (page) => inventoryDialogLayer(page, 'importCsv'),
    returnFocus: importStateReturnFocus,
  },
  'inventory.import-preview': {
    confirmDiscard: true,
    trigger: async ({ page }) => {
      const dialog = await importWithFile(page, importFile('mixed'));
      // The preview waits for the repeat check of the chosen file.
      await expect(csvImportRepeatChecked(dialog)).toBeVisible();
      return csvImportButtonOf(dialog, 'importPreview');
    },
    layer: importLayer,
    returnFocus: importStateReturnFocus,
  },
  'inventory.import-result': {
    trigger: async ({ page }) => {
      const dialog = await importWithFile(page, importFile('mixed'));
      await expect(csvImportRepeatChecked(dialog)).toBeVisible();
      await csvImportButtonOf(dialog, 'importPreview').click();
      return csvImportButtonOf(dialog, 'importBook');
    },
    layer: importLayer,
    returnFocus: importStateReturnFocus,
  },
  'inventory.import-repeat': {
    confirmDiscard: true,
    trigger: async ({ page, world }) => {
      const file = importFile('mixed');
      await seedBookedImportBatch({
        orgId: world.orgId,
        actorId: world.users.buero.id,
        fileName: file.name,
        content: file.buffer,
      });
      const dialog = await importWithFile(page, file);
      await expect(csvImportButtonOf(dialog, 'importRepeatConfirm')).toBeVisible();
      // The warning shows before any submit; Enter on the file choice keeps focus on the first control.
      return csvImportFileButton(dialog);
    },
    layer: importLayer,
    returnFocus: importStateReturnFocus,
  },
  'inventory.import-empty-file': {
    confirmDiscard: true,
    trigger: async ({ page }) =>
      csvImportButtonOf(await importWithFile(page, importFile('header-only')), 'importPreview'),
    layer: importLayer,
    returnFocus: importStateReturnFocus,
  },
  'inventory.import-read-failure': {
    confirmDiscard: true,
    trigger: async ({ page }) => {
      // The browser cannot read the chosen file, as with a file removed after the choice.
      await page.evaluate(() => {
        File.prototype.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotReadableError'));
      });
      return csvImportButtonOf(await importWithFile(page, importFile('mixed')), 'importPreview');
    },
    layer: importLayer,
    returnFocus: importStateReturnFocus,
  },
  'inventory.item': {
    trigger: async ({ page }) => createItemButton(page),
    layer: itemCreateLayer,
  },
  'inventory.item-edit': {
    trigger: async (context) => {
      await prepareSeededArticle(context);
      return openMenuItem(seededArticleActionsButton(context), inventoryRowActionItem(context.page, 'edit'));
    },
    layer: editItemLayer,
    returnFocus: seededArticleActionsButton,
  },
  // The tab triggers open their tab in the open dialog: the captures of „Lieferanten“ and „Preise“.
  'inventory.item-suppliers': {
    trigger: (context) => articleTab(context, 'Lieferanten'),
    layer: editItemLayer,
    returnFocus: seededArticleActionsButton,
  },
  'inventory.item-prices': {
    trigger: (context) => articleTab(context, 'Preise'),
    layer: editItemLayer,
    returnFocus: seededArticleActionsButton,
  },
  'inventory.article-supplier': {
    trigger: async (context) => {
      const dialog = await openSeededArticle(context);
      await dialog.getByRole('tab', { name: 'Lieferanten', exact: true }).click();
      return supplierRowButton(dialog, 'Großhandel Nordrohr', 'Bearbeiten');
    },
    layer: (page) => page.getByRole('dialog', { name: 'Lieferant bearbeiten', exact: true }),
    returnFocus: ({ page }) => supplierRowButton(editItemLayer(page), 'Großhandel Nordrohr', 'Bearbeiten'),
    parents: (page) => [editItemLayer(page)],
  },
  'inventory.article-supplier-remove': {
    trigger: async (context) => {
      const dialog = await openSeededArticle(context);
      await dialog.getByRole('tab', { name: 'Lieferanten', exact: true }).click();
      return supplierRowButton(dialog, 'Großhandel Südrohr', 'Entfernen');
    },
    layer: (page) => page.getByRole('alertdialog', { name: /^Lieferant „.+“ entfernen\?$/ }),
    returnFocus: ({ page }) => supplierRowButton(editItemLayer(page), 'Großhandel Südrohr', 'Entfernen'),
    parents: (page) => [editItemLayer(page)],
  },
  'inventory.job-materials': {
    trigger: async ({ page }) => {
      // The plan action stays disabled while the organization has no items.
      const button = materialPlanButton(page);
      await expect(button).toBeEnabled();
      return button;
    },
    layer: materialPlanLayer,
  },
  'inventory.job-material-reservation': {
    trigger: async ({ page, world }) => {
      // A project of its own with one planned line of its own, so no other audit's page gains a line.
      const projectNumber = await surfaceFixture(world, 'inventory.reservation-project', async () => {
        const number = `RES-${world.runId}`;
        const projectId = await seedProject({
          orgId: world.orgId,
          actorId: world.users.admin.id,
          projectNumber: number,
          name: worldName('Neubau Reservierung', world.runId),
        });
        const { error } = await createAdminClient().rpc(
          'plan_job_material',
          rpcArgs('plan_job_material', {
            p_organization_id: world.orgId,
            p_actor_id: world.users.admin.id,
            p_job_id: null,
            p_project_id: projectId,
            p_item_id: world.inventory.itemId,
            p_planned_quantity: 2,
            p_preferred_location_id: world.inventory.locationId,
            p_notes: null,
            p_source_kind: null,
            p_source_id: null,
          }),
        );
        if (error) throw new Error(`Failed to plan the reservation line: ${error.message}`);
        return number;
      });
      await page.goto(`/auftraege/projekt/${projectNumber}`);
      return openMaterialLineCommand(page, world.inventory.itemName, 'Reservieren');
    },
    layer: (page) => page.getByRole('dialog', { name: 'Material reservieren', exact: true }),
    returnFocus: ({ page, world }) => materialLineMenuButton(page, world.inventory.itemName),
  },
  'inventory.location': {
    mainView: { tab: 'locations' },
    trigger: async ({ page }) => {
      await page.goto('/inventar?tab=locations');
      return createLocationButton(page);
    },
    layer: (page) => inventoryDialogLayer(page, 'createLocation'),
  },
  'inventory.transfer': {
    trigger: async (context) => {
      await surfaceFixture(context.world, 'inventory.transfer-destination', async () => {
        const { data, error } = await createAdminClient()
          .from('inventory_locations')
          .insert({
            organization_id: context.world.orgId,
            created_by: context.world.users.admin.id,
            name: worldName('Fahrzeug Umlagerung', context.world.runId),
            location_type: 'vehicle',
          })
          .select('id')
          .single();
        if (error || !data) throw new Error('Failed to seed the transfer destination.');
        return data.id;
      });
      await context.page.goto('/inventar');
      return inventoryItemRow(context.page, context.world.inventory.itemName)
        .getByRole('button', { name: 'Umlagern', exact: true })
        .first();
    },
    layer: (page) => page.getByRole('dialog', { name: 'Bestand umlagern', exact: true }),
  },
  'inventory.stock-adjustment': {
    trigger: (context) =>
      openMenuItem(seededItemActionsButton(context), inventoryRowActionItem(context.page, 'adjustStock')),
    layer: (page) => inventoryDialogLayer(page, 'adjustStock'),
    returnFocus: seededItemActionsButton,
  },
  'inventory.order-create': {
    mainView: { tab: 'orders' },
    trigger: async ({ page }) => {
      await page.goto('/inventar?tab=orders');
      return page.getByRole('button', { name: 'Bestellung anlegen', exact: true }).first();
    },
    layer: (page) => page.getByRole('dialog', { name: 'Bestellung anlegen', exact: true }),
  },
  'inventory.ids-shop': {
    mainView: { tab: 'orders' },
    trigger: async ({ page }) => {
      await page.goto('/inventar?tab=orders');
      return page.getByRole('button', { name: 'Im Shop bestellen', exact: true }).first();
    },
    layer: (page) => page.getByRole('dialog', { name: 'Im Shop bestellen', exact: true }),
  },
  'inventory.order-cancel': {
    trigger: async ({ page }) => page.getByRole('button', { name: 'Stornieren', exact: true }),
    layer: (page) => page.getByRole('alertdialog', { name: /^Bestellung „.+“ stornieren\?$/ }),
  },
  'inventory.ids-basket-discard': {
    trigger: async ({ page }) => page.getByRole('button', { name: 'Warenkorb verwerfen', exact: true }),
    layer: (page) => page.getByRole('alertdialog', { name: 'Warenkorb verwerfen?', exact: true }),
  },
  'inventory.goods-receipt': {
    trigger: async ({ page }) => page.getByRole('button', { name: 'Wareneingang buchen', exact: true }),
    layer: (page) => page.getByRole('dialog', { name: 'Wareneingang buchen', exact: true }),
  },
  'inventory.stock-count-discard': {
    trigger: async ({ page }) => page.getByRole('button', { name: 'Zählung verwerfen', exact: true }),
    layer: (page) => page.getByRole('alertdialog', { name: 'Zählung verwerfen?', exact: true }),
  },
} satisfies Partial<Record<DialogOpenerId, DialogOpener>>;

function seededLeistungName(context: SurfaceContext): string {
  return worldName('Layout Montage Heizung', context.world.runId);
}

/** One Leistung with a past, a current and a coming price, so the history shows every state. */
async function prepareLeistung(context: SurfaceContext): Promise<string> {
  const { world, page } = context;
  const name = seededLeistungName(context);
  await surfaceFixture(world, 'commercial.leistung', () =>
    seedLeistung({
      orgId: world.orgId,
      actorId: world.users.admin.id,
      leistungNumber: `L-${world.runId}`,
      name,
      description: 'Stundensatz Monteur',
      prices: [
        { validFrom: '2020-01-01', salePriceCents: 6200, costRateCents: 4000 },
        { validFrom: '2021-01-01', salePriceCents: 6500, costRateCents: 4200 },
        { validFrom: '2099-01-01', salePriceCents: 7500, costRateCents: 4600 },
      ],
    }),
  );
  // The search narrows the list to this world's Leistung.
  await page.goto(`/angebote/leistungen?q=${encodeURIComponent(`L-${world.runId}`)}`);
  return name;
}

function seededRowActionsButton(context: SurfaceContext) {
  return leistungRowActionsButton(leistungRow(context.page, seededLeistungName(context)));
}

/** The next step only this stage offers: it proves the stage where „Weitere Aktionen“ stands on several. */
const STAGE_STEPS = { offen: 'Annahme erfassen', angenommen: 'In Arbeit übernehmen' } as const;

/** A rare step of a decided-on offer, in its menu „Weitere Aktionen“. */
async function offerDecisionMenuItem(
  context: SurfaceContext,
  stage: Extract<OfferDecisionStage, 'offen' | 'angenommen'>,
  name: string,
): Promise<Locator> {
  return openMenuItem(
    await offerDecisionButton(context, stage, 'Weitere Aktionen'),
    context.page.getByRole('menuitem', { name, exact: true }),
  );
}

/**
 * A decision step's button on a sent offer of the stage, as on the offer an
 * acceptance set opened; else on the world's offer of that stage.
 */
async function offerDecisionButton(
  { page, world }: SurfaceContext,
  stage: Extract<OfferDecisionStage, 'offen' | 'angenommen'>,
  name: string,
): Promise<Locator> {
  const main = page.getByRole('main');
  const button = main.getByRole('button', { name, exact: true });
  const stageStep = main.getByRole('button', { name: STAGE_STEPS[stage], exact: true });
  const onOffer = /\/angebote\/[0-9a-f-]{36}$/.test(page.url());
  if (onOffer && (await stageStep.count()) === 1 && (await button.count()) === 1) return button;
  const offerId = await surfaceFixture(world, `commercial.offer-decision-${stage}`, () =>
    seedDecidedOffer(
      world,
      stage === 'offen' ? 'Heizungsmodernisierung Zedernhof' : 'Heizungsmodernisierung Mispelweg',
      stage,
    ),
  );
  await page.goto(`/angebote/${offerId}`);
  return button;
}

/** The menu that holds an offer's rare steps, and on a phone „Bearbeiten“ too. */
const offerMenuButton = ({ page }: SurfaceContext): Locator =>
  page.getByRole('main').getByRole('button', { name: 'Weitere Aktionen', exact: true });
const offerReviseButton = ({ page }: SurfaceContext): Locator =>
  page.getByRole('main').getByRole('button', { name: 'Bearbeiten', exact: true });

export const COMMERCIAL_OPENERS = {
  'commercial.credit-expect': creditOpener('expect'),
  'commercial.credit-assign': creditOpener('assign'),
  'commercial.credit-give-up': creditOpener('giveUp'),
  'commercial.credit-take-back': creditOpener('takeBack'),
  'commercial.offset': {
    trigger: async ({ page, world }) => {
      const suffix = await surfaceFixture(world, 'commercial.open-items', () =>
        seedOpenPair(world.orgId, world.users.admin.id),
      );
      await page.goto('/rechnungen/offene-posten?bei=lieferanten&q=' + suffix);
      await page.getByRole('link', { name: new RegExp('GS-' + suffix) }).click();
      return page.getByRole('main').getByRole('button', { name: supplierPaymentCopy.offset, exact: true });
    },
    layer: (page) => page.getByRole('dialog', { name: supplierPaymentCopy.offsetDialog }),
    prepareLayer: async (layer) => {
      await expect(layer.getByRole('radio')).toBeVisible();
    },
  },
  'commercial.reverse-payment': {
    trigger: async ({ page, world }) => {
      await openIssuedInvoice(page, world, 'paid');
      return openMenuItem(paymentMenu(page), page.getByRole('menuitem', { name: paymentCopy.undo }));
    },
    returnFocus: ({ page }) => paymentMenu(page),
    layer: (page) => page.getByRole('dialog', { name: paymentCopy.reversal }),
  },
  'commercial.payment': {
    trigger: async ({ page, world }) => {
      await openIssuedInvoice(page, world);
      return page.getByRole('main').getByRole('button', { name: paymentCopy.payment, exact: true });
    },
    layer: (page) => page.getByRole('dialog', { name: paymentCopy.payment }),
  },
  'commercial.offer': {
    trigger: async ({ page }) =>
      page.getByRole('main').getByRole('button', { name: 'Angebot anlegen', exact: true }),
    layer: (page) => page.getByRole('dialog', { name: 'Angebot anlegen', exact: true }),
  },
  'commercial.offer-header': {
    trigger: async ({ page }) =>
      page.getByRole('main').getByRole('button', { name: 'Bearbeiten', exact: true }),
    layer: (page) => page.getByRole('dialog', { name: 'Angebotskopf bearbeiten', exact: true }),
  },
  'commercial.offer-preview': {
    trigger: async ({ page }) =>
      page.getByRole('main').getByRole('button', { name: 'Vorschau', exact: true }),
    layer: (page) => page.getByRole('dialog', { name: /^Vorschau ANG-/ }),
  },
  'commercial.offer-revision': {
    // The audit world's offer is a draft: „Bearbeiten“ of a sent one starts its next revision.
    trigger: async (context) => {
      const { page, world } = context;
      const offerId = await surfaceFixture(world, 'commercial.offer-revision', () =>
        seedRevisedOffer(world, 'Layout Angebot gesendet', 'sent'),
      );
      await page.goto(`/angebote/${offerId}`);
      await expect(offerMenuButton(context)).toBeVisible();
      const button = offerReviseButton(context);
      if (await button.isVisible()) return button;
      return openMenuItem(
        offerMenuButton(context),
        page.getByRole('menuitem', { name: 'Bearbeiten', exact: true }),
      );
    },
    returnFocus: (context) => offerReviseButton(context).or(offerMenuButton(context)).first(),
    layer: (page) => page.getByRole('alertdialog', { name: /^Revision \d+ bearbeiten\?$/ }),
  },
  'commercial.offer-acceptance': {
    trigger: (context) => offerDecisionButton(context, 'offen', 'Annahme erfassen'),
    layer: (page) => page.getByRole('dialog', { name: /^Annahme von Revision \d+ erfassen$/ }),
  },
  'commercial.offer-rejection': {
    trigger: (context) => offerDecisionMenuItem(context, 'offen', 'Ablehnung erfassen'),
    returnFocus: offerMenuButton,
    layer: (page) => page.getByRole('dialog', { name: 'Ablehnung erfassen', exact: true }),
  },
  'commercial.offer-withdrawal': {
    trigger: (context) => offerDecisionMenuItem(context, 'offen', 'Zurückziehen'),
    returnFocus: offerMenuButton,
    layer: (page) => page.getByRole('dialog', { name: 'Angebot zurückziehen', exact: true }),
  },
  'commercial.offer-acceptance-withdrawal': {
    trigger: (context) => offerDecisionMenuItem(context, 'angenommen', 'Annahme zurücknehmen'),
    returnFocus: offerMenuButton,
    layer: (page) => page.getByRole('dialog', { name: 'Annahme zurücknehmen', exact: true }),
  },
  'commercial.offer-conversion': {
    trigger: (context) => offerDecisionButton(context, 'angenommen', 'In Arbeit übernehmen'),
    layer: (page) => page.getByRole('dialog', { name: 'In Arbeit übernehmen', exact: true }),
  },
  'commercial.handover-reject': {
    trigger: async ({ page, world }) => {
      await openAccountingHandover(page, world);
      return page.getByRole('main').getByRole('button', { name: 'Abgelehnt', exact: true });
    },
    layer: (page) => page.getByRole('dialog', { name: 'Als abgelehnt eintragen' }),
  },
  'commercial.invoice-order': {
    trigger: async ({ page, world }) => {
      const record = await assignedIncomingRecord(world, world.orgId, world.users.admin.id);
      await page.goto('/rechnungen/eingang/' + record.supplier_invoice_id);
      return page.getByRole('main').getByRole('button', { name: 'Bestellung zuordnen' });
    },
    layer: (page) => page.getByRole('dialog', { name: 'Bestellung zuordnen' }),
  },
  'commercial.incoming-dispute': incomingReasonOpener(
    'Als strittig markieren',
    'Rechnung als strittig markieren',
  ),
  'commercial.incoming-reject': incomingReasonOpener('Ablehnen', 'Rechnung ablehnen'),
  'commercial.incoming-reopen': incomingReasonOpener('Wieder öffnen', 'Rechnung wieder öffnen', true),
  'commercial.incoming-discard': {
    trigger: async ({ page }) => {
      const main = page.getByRole('main');
      await main.getByRole('button', { name: 'Weitere Aktionen' }).click();
      await page.getByRole('menuitem', { name: 'Werte korrigieren' }).click();
      await main.getByLabel('Rechnungsnummer').fill('E-2');
      return main.getByRole('button', { name: 'Abbrechen' });
    },
    layer: (page) => page.getByRole('alertdialog', { name: 'Ungespeicherte Änderungen verwerfen?' }),
  },
  'commercial.incoming-supplier': {
    trigger: async ({ page }) =>
      page.getByRole('main').getByRole('button', { name: 'Lieferant zuordnen', exact: true }),
    layer: (page) => page.getByRole('dialog', { name: 'Lieferant zuordnen' }),
  },
  'commercial.incoming-duplicate': {
    trigger: ({ page }) => offerDuplicate(page),
    layer: (page) => page.getByRole('dialog', { name: 'Rechnung trotzdem aufnehmen?' }),
    discardParent: async (page) => {
      const upload = uploadLayer(page);
      await pressKey(upload, 'Escape');
      await upload.getByRole('button', { name: 'Trotzdem schließen' }).click();
      await expect(upload).toBeHidden();
    },
  },
  'commercial.invoice': {
    trigger: async ({ page }) =>
      page.getByRole('main').getByRole('button', { name: 'Rechnung erstellen', exact: true }),
    layer: (page) => page.getByRole('dialog', { name: 'Rechnung erstellen', exact: true }),
  },
  'commercial.invoice-delete': {
    trigger: async (context) => {
      await openDraftInvoice(context);
      return openMenuItem(
        invoiceActionsMenu(context.page),
        context.page.getByRole('menuitem', { name: 'Entwurf löschen', exact: true }),
      );
    },
    returnFocus: ({ page }) => invoiceActionsMenu(page),
    layer: (page) => page.getByRole('alertdialog', { name: /^Entwurf für „.+“ löschen\?$/ }),
  },
  'commercial.invoice-send': {
    trigger: async (context) => invoiceDeliveryButton(context, 'Per E-Mail senden'),
    layer: (page) => page.getByRole('dialog', { name: 'Rechnung per E-Mail senden', exact: true }),
  },
  // The newest revision's sends; the audit waits for their read to settle.
  'commercial.offer-delivery': { trigger: offerDeliveryButton, layer: offerDeliveryLayer },
  // The email step: recipient, subject and text before „Senden“.
  'commercial.offer-delivery-email': {
    trigger: offerDeliveryButton,
    layer: offerDeliveryLayer,
    prepareLayer: async (layer) => {
      await layer.getByRole('button', { name: 'Per E-Mail senden', exact: true }).click();
      await expect(layer.getByRole('textbox', { name: 'Empfänger' })).toBeVisible();
    },
  },
  'commercial.invoice-sent-manually': {
    trigger: async (context) => invoiceDeliveryButton(context, 'Als manuell versendet markieren'),
    layer: (page) => page.getByRole('dialog', { name: 'Als manuell versendet markieren', exact: true }),
  },
  'commercial.invoice-cancel': {
    trigger: async ({ page, world }) => {
      await openIssuedInvoice(page, world);
      return invoiceCancelTrigger(page, 'cancel');
    },
    returnFocus: ({ page }) => invoiceCancelReturn(page, 'cancel'),
    layer: (page) => page.getByRole('dialog', { name: /^Rechnung .+ stornieren\?$/ }),
  },
  'commercial.invoice-correct': {
    trigger: async ({ page, world }) => {
      await openIssuedInvoice(page, world);
      return invoiceCancelTrigger(page, 'correct');
    },
    returnFocus: ({ page }) => invoiceCancelReturn(page, 'correct'),
    layer: (page) => page.getByRole('dialog', { name: /^Rechnung .+ korrigieren\?$/ }),
  },
  'commercial.invoice-issue': {
    trigger: async (context) => {
      await openDraftInvoice(context);
      return context.page.getByRole('main').getByRole('button', { name: 'Ausstellen', exact: true });
    },
    layer: (page) => page.getByRole('alertdialog', { name: 'Rechnung ausstellen?', exact: true }),
  },
  'commercial.invoice-release': {
    trigger: async (context) => releaseInvoiceButton(context, 'Freigeben'),
    layer: (page) =>
      page.getByRole('alertdialog', { name: 'Rechnung freigeben und ausstellen?', exact: true }),
  },
  'commercial.invoice-return': {
    trigger: async (context) => releaseInvoiceButton(context, 'Zurückgeben'),
    layer: (page) => page.getByRole('dialog', { name: 'Rechnung zurückgeben?', exact: true }),
  },
  'commercial.invoice-batch-release': {
    trigger: async ({ page, world }) => {
      const seed = invoiceReleaseSeed(world);
      await surfaceFixture(world, seed.name, seed.create);
      await page.goto('/rechnungen/freigabe');
      const button = page.getByRole('main').getByRole('button', { name: /^Alle unauffälligen freigeben/ });
      await expect(button).toBeVisible();
      return button;
    },
    layer: (page) => page.getByRole('alertdialog', { name: /Rechnung(en)? freigeben\?$/ }),
  },
  'commercial.leistung': {
    trigger: async ({ page }) => createLeistungButton(page),
    layer: (page) => leistungDialogLayer(page, 'create'),
  },
  'commercial.leistungspaket': {
    trigger: async ({ page }) => createPackageButton(page),
    layer: (page) => packageDialogLayer(page, 'create'),
  },
  'commercial.textbaustein': {
    trigger: async ({ page }) => createTextBlockButton(page),
    layer: (page) => textBlockDialogLayer(page),
  },
  'commercial.leistung-prices': {
    trigger: async (context) => {
      await prepareLeistung(context);
      return openMenuItem(seededRowActionsButton(context), leistungRowActionItem(context.page, 'prices'));
    },
    layer: leistungPriceDialogLayer,
    returnFocus: seededRowActionsButton,
  },
} satisfies Partial<Record<DialogOpenerId, DialogOpener>>;
