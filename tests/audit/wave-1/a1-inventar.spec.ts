import { interactionRoot } from '../../../lib/testing/interaction-audit/measure';
import {
  bookStockTransfer,
  openStockTransfer,
  transferField,
  transferHistoryEntry,
  TRANSFER_TOTAL_UNCHANGED,
} from '../../golden/support/steps/inventory-transfer';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { settled } from '../../golden/support/steps/interaction';
import { writeCapture, settleAcceptanceEntries } from '../support/acceptance-captures';
import { expect, test } from '../support/fixtures';
import {
  formatInventoryQuantity,
  getInventoryUnitLabel,
  INVENTORY_HISTORY_KIND_LABELS,
  INVENTORY_ITEM_TYPE_LABELS,
  INVENTORY_LOCATION_TYPE_LABELS,
  INVENTORY_STOCK_UNCHANGED_LABEL,
  INVENTORY_MOVEMENT_TYPE_LABELS,
} from '../../../lib/inventory/types';
import { getInventoryLedgerState } from '../../golden/support/db/inventory';
import { observeRouteRenders } from '../../golden/support/route-renders';
import {
  addArticlePriceFromToday,
  ARTICLE_PREFERRED_SUPPLIER,
  articleSupplierRow,
  closeArticleDialog,
  createInventoryItem,
  createInventoryLocation,
  createItemButton,
  createLocationButton,
  csvImportButtonOf,
  csvImportRepeatChecked,
  csvImportRow,
  INVENTORY_COPY,
  INVENTORY_VIEWS,
  inventoryDialog,
  inventoryField,
  inventoryImportColumnPicker,
  inventoryImportFileInput,
  inventoryLocationCard,
  inventoryRow,
  inventoryTab,
  itemSearchField,
  openInventoryRareAction,
  chooseInventoryItemLocationFilter,
  chooseInventoryItemTypeFilter,
  JOB_MATERIAL_ACTIONS,
  jobMaterialLine,
  jobMaterialLineAction,
  materialReturnedText,
  materialTakenText,
  materialLinePendingStatus,
  materialUsedText,
  openItemRowAction,
  setArticleSupplierNumber,
  pendingLocationStatus,
  planMaterialOnDetailPage,
  projectMaterialTotal,
  takeMaterialOnJobPage,
} from '../../golden/support/steps/inventory';
import { projectQualificationSection } from '../../golden/support/steps/qualifications';
import {
  expectGone,
  SHARED_COPY,
  selectFromSearchable,
  testData,
  textInDom,
  visibleText,
} from '../../golden/support/steps/shared';
import { getWorkLifecycleState } from '../../golden/support/db/work';
import { createJob, createProject } from '../../golden/support/steps/work-creation';
import { transitionWork, confirmLifecycleReason } from '../../golden/support/steps/work-lifecycle';
import { createJobOnProjectPage } from '../../golden/support/steps/work-projects';
import { bookMaterialDialog, bookMaterialUse } from '../support/a1-steps';
import { switchScheme } from '../../../lib/testing/scheme';

test.afterEach(async ({}, testInfo) => {
  settleAcceptanceEntries(testInfo);
});

/** The caller proves the operational state, then records both widths and themes for the lead. */
async function captureTransferState(
  page: Page,
  testInfo: TestInfo,
  phase: 'before' | 'dialog' | 'history',
  itemName: string,
  scope: Locator,
): Promise<void> {
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    for (const scheme of ['light', 'dark'] as const) {
      await switchScheme(page, scheme);
      await settled(page);
      if (phase === 'history') await transferHistoryEntry(page, itemName).scrollIntoViewIfNeeded();
      await writeCapture(
        page,
        testInfo,
        'inventory-transfer',
        {
          id: phase,
          role: 'admin',
          view: phase === 'dialog' ? 'dialog' : 'page',
          primaryView: `/inventar:transfer:${phase}:ready`,
        },
        '/inventar',
        width,
        scheme,
        scope,
        scheme === 'dark',
      );
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await switchScheme(page, 'light');
}

/** Employee screens use the same capture registry without adding a permanent acceptance set. */
async function captureEmployeeStock(
  page: Page,
  testInfo: TestInfo,
  phase: 'lager' | 'dialog',
  scope: Locator,
): Promise<void> {
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    for (const scheme of ['light', 'dark'] as const) {
      await switchScheme(page, scheme);
      await settled(page);
      await writeCapture(
        page,
        testInfo,
        'employee-inventory',
        {
          id: phase,
          role: 'employee',
          view: phase === 'dialog' ? 'dialog' : 'page',
          primaryView: `/inventar:stock:${phase}:ready`,
        },
        '/inventar',
        width,
        scheme,
        scope,
        scheme === 'dark',
      );
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await switchScheme(page, 'light');
}

test.describe('A1 Inventar @AUDIT-W1-A1', () => {
  test('A1-39/A1-42: Material planen, geplant und ungeplant entnehmen, Projekt summiert', async ({
    adminPage,
    employeePage,
    world,
  }) => {
    const projectNumber = `A1-MAT-P-${world.runId}`;
    const jobNumber = `A1-MAT-J-${world.runId}`;
    await createProject(adminPage, { projectNumber, title: `A1 Materialprojekt ${world.runId}` });
    await createJob(adminPage, {
      jobNumber,
      title: `A1 Materialauftrag ${world.runId}`,
      projectNumber,
      assignEmployeeName: 'Emil',
    });

    await adminPage.goto(`/auftraege/${jobNumber}`);
    await adminPage.waitForLoadState('networkidle');
    const stockBeforeJobPlan = await getInventoryLedgerState(
      world.orgId,
      world.inventory.itemId,
      world.inventory.locationId,
    );
    await planMaterialOnDetailPage(adminPage, {
      itemName: world.inventory.itemName,
      locationName: world.inventory.locationName,
      quantity: 3,
    });
    // Planning reserves nothing: the stock ledger is unchanged.
    expect(
      await getInventoryLedgerState(world.orgId, world.inventory.itemId, world.inventory.locationId),
    ).toEqual(stockBeforeJobPlan);

    await employeePage.goto(`/auftraege/${jobNumber}`);
    const materialLine = jobMaterialLine(employeePage, world.inventory.itemName);
    await bookMaterialDialog(
      employeePage,
      jobMaterialLineAction(materialLine, 'take'),
      JOB_MATERIAL_ACTIONS.take.heading,
      '2',
    );
    // A use moves no stock: the material left the Lager at the take.
    const stockBeforeUse = await getInventoryLedgerState(
      world.orgId,
      world.inventory.itemId,
      world.inventory.locationId,
    );
    await bookMaterialUse(employeePage, jobMaterialLineAction(materialLine, 'use'), '1');
    // The line shows the use at once; its pending mark clears only after the write and the fresh read.
    await expectGone(materialLinePendingStatus(materialLine));
    await expect(materialLine).toContainText(materialUsedText(1));
    expect(
      await getInventoryLedgerState(world.orgId, world.inventory.itemId, world.inventory.locationId),
    ).toEqual(stockBeforeUse);
    await bookMaterialDialog(
      employeePage,
      jobMaterialLineAction(materialLine, 'return'),
      JOB_MATERIAL_ACTIONS.return.heading,
      '1',
      JOB_MATERIAL_ACTIONS.return.submit,
    );
    await expect(materialLine).toContainText(materialTakenText(2));
    await expect(materialLine).toContainText(materialReturnedText(1));
    await expect(materialLine).toContainText(world.inventory.itemName);
    await expect(materialLine).not.toContainText(INVENTORY_COPY.billable);
    await takeMaterialOnJobPage(employeePage, jobNumber, world.inventory.itemName, 1);

    await adminPage.goto(`/auftraege/projekt/${projectNumber}`);
    const stockBeforeDirectPlan = await getInventoryLedgerState(
      world.orgId,
      world.inventory.itemId,
      world.inventory.locationId,
    );
    // P1-13 adds the project qualification client section immediately before
    // material. Wait for that boundary to hydrate so the first material click
    // cannot land on the streamed HTML before its handler is attached.
    await expect(projectQualificationSection(adminPage)).toBeVisible();
    await planMaterialOnDetailPage(adminPage, {
      itemName: world.inventory.itemName,
      locationName: world.inventory.locationName,
      quantity: 1,
    });
    expect(
      await getInventoryLedgerState(world.orgId, world.inventory.itemId, world.inventory.locationId),
    ).toEqual(stockBeforeDirectPlan);
    await expect(textInDom(adminPage, INVENTORY_COPY.material.noDirectProjectMaterial)).toHaveCount(0);
    await expect(visibleText(adminPage, INVENTORY_COPY.material.inheritedFromJobs)).toBeVisible();
    await expect(visibleText(adminPage, INVENTORY_COPY.material.projectTotal)).toBeVisible();
    await expect(visibleText(adminPage, world.inventory.itemName)).toBeVisible();
    const projectTotal = projectMaterialTotal(adminPage, world.inventory.itemId);
    await expect(projectTotal).toContainText(INVENTORY_COPY.materialDemand);
    await expect(projectTotal).toContainText(materialTakenText(3));
    await expect(projectTotal).toContainText(materialReturnedText(1));
    // Takes and returns decide no billability: only a billing step hands material on as billable.
    await expect(projectTotal).not.toContainText(INVENTORY_COPY.billable);

    // The office finds the worker's use in the movement history: its own kind,
    // no stock effect, and a link to the job.
    await adminPage.goto(`/inventar?tab=movements&kind=job_use&person=${world.users.employee.id}`);
    const useRow = inventoryRow(adminPage, jobNumber);
    await expect(useRow).toHaveCount(1);
    await expect(useRow).toContainText(INVENTORY_HISTORY_KIND_LABELS.job_use);
    await expect(useRow).toContainText(INVENTORY_STOCK_UNCHANGED_LABEL);
    await expect(useRow.getByRole('link', { name: new RegExp(jobNumber) })).toHaveAttribute(
      'href',
      `/auftraege/projekt/${encodeURIComponent(projectNumber)}/${encodeURIComponent(jobNumber)}`,
    );
  });

  test('Stornieren und Wiederöffnen ändern offenen Bedarf in einer zweiten Sitzung', async ({
    adminPage,
    bueroPage,
    world,
  }) => {
    const itemName = `A1 Storno Fitting ${world.runId}`;
    const jobNumber = `A1-STORNO-${world.runId}`;
    await test.step('A job plans material and the office sees its open demand', async () => {
      await createInventoryItem(adminPage, { name: itemName });
      await createJob(adminPage, { jobNumber, title: `A1 Storno Auftrag ${world.runId}` });
      await adminPage.goto(`/auftraege/${jobNumber}`);
      await planMaterialOnDetailPage(adminPage, {
        itemName,
        locationName: world.inventory.locationName,
        quantity: 3,
      });
      await bueroPage.goto(`/inventar?tab=planned&search=${encodeURIComponent(itemName)}`);
      await expect(inventoryRow(bueroPage, itemName)).toBeVisible();
      await settled(bueroPage);
    });

    await test.step('Cancelling the job removes its demand in the other session', async () => {
      await transitionWork(adminPage, 'not_started', 'cancelled', { reason: 'Kunde hat abgesagt' });
      await expectGone(inventoryRow(bueroPage, itemName));
      expect((await getWorkLifecycleState(world.orgId, { jobNumber })).snapshot.executionState).toBe(
        'cancelled',
      );
    });

    await test.step('Reopening the job brings its demand back', async () => {
      await transitionWork(adminPage, 'cancelled', 'not_started', { reason: 'Kunde hat erneut beauftragt' });
      await expect(inventoryRow(bueroPage, itemName)).toBeVisible();
      expect((await getWorkLifecycleState(world.orgId, { jobNumber })).snapshot.executionState).toBe(
        'not_started',
      );
    });
  });

  test('Automatisch ableiten entfernt den Bedarf eines stornierten Projekts in der zweiten Sitzung', async ({
    adminPage,
    bueroPage,
    world,
  }) => {
    const itemName = `A1 Abgeleitet Fitting ${world.runId}`;
    const projectNumber = `A1-ABLEIT-P-${world.runId}`;
    const jobNumber = `A1-ABLEIT-J-${world.runId}`;
    await test.step('A started project with its only job cancelled plans material', async () => {
      await createInventoryItem(adminPage, { name: itemName });
      await createProject(adminPage, { projectNumber, title: `A1 Abgeleitet Projekt ${world.runId}` });
      await createJob(adminPage, { jobNumber, title: `A1 Abgeleitet Auftrag ${world.runId}`, projectNumber });
      await adminPage.goto(`/auftraege/projekt/${projectNumber}`);
      await transitionWork(adminPage, 'not_started', 'in_progress', { reason: 'Büro beginnt das Projekt' });
      await adminPage.goto(`/auftraege/projekt/${projectNumber}/${jobNumber}`);
      await transitionWork(adminPage, 'not_started', 'cancelled', { reason: 'Kunde hat abgesagt' });
      await adminPage.goto(`/auftraege/projekt/${projectNumber}`);
      await planMaterialOnDetailPage(adminPage, {
        itemName,
        locationName: world.inventory.locationName,
        quantity: 3,
      });
      await bueroPage.goto(`/inventar?tab=planned&search=${encodeURIComponent(itemName)}`);
      await expect(inventoryRow(bueroPage, itemName)).toBeVisible();
      await settled(bueroPage);
    });

    await test.step('Deriving the state again cancels the project and removes its demand in the other session', async () => {
      const dialog = await confirmLifecycleReason(
        adminPage,
        'deriveAutomatically',
        'Projekt folgt wieder seinen Aufträgen',
      );
      await expect(dialog).toHaveCount(0);
      await expectGone(inventoryRow(bueroPage, itemName));
      const state = await getWorkLifecycleState(world.orgId, { projectNumber });
      expect(state.snapshot.executionState).toBe('cancelled');
      expect(state.entity).toMatchObject({ execution_state_override: null });
    });

    await test.step('Creating a job reopens derived project demand in the other session', async () => {
      await createJobOnProjectPage(adminPage, {
        projectNumber,
        jobNumber: `A1-ABLEIT-NEU-${world.runId}`,
        title: `A1 Weiterer Auftrag ${world.runId}`,
      });
      await expect(inventoryRow(bueroPage, itemName)).toBeVisible();
      const state = await getWorkLifecycleState(world.orgId, { projectNumber });
      expect(state.snapshot.executionState).toBe('not_started');
      expect(state.entity).toMatchObject({ execution_state_override: null });
    });
  });

  test('A1-40/A1-44: Artikel und Lager per UI sowie alle Inventaransichten', async ({
    adminPage,
    bueroPage,
    world,
  }) => {
    const inventoryLocationName = `A1 Lager ${world.runId}`;
    const inventoryItemName = `A1 Artikel ${world.runId}`;
    await createInventoryLocation(adminPage, { orgId: world.orgId, name: inventoryLocationName });
    await createInventoryItem(adminPage, {
      name: inventoryItemName,
      unit: 'meter',
      locationName: inventoryLocationName,
      initialQuantity: 5,
      supplierName: `A1 Lieferant ${world.runId}`,
    });
    await adminPage.goto('/inventar');
    await openItemRowAction(adminPage, inventoryRow(adminPage, inventoryItemName), 'edit');
    const editDialog = inventoryDialog(adminPage, 'editItem');
    await inventoryField(editDialog, 'itemType').click();
    for (const type of ['material', 'consumable', 'tool', 'asset'] as const) {
      await expect(
        adminPage.getByRole('option', { name: INVENTORY_ITEM_TYPE_LABELS[type], exact: true }),
      ).toBeVisible();
    }
    await adminPage.getByRole('option', { name: INVENTORY_ITEM_TYPE_LABELS.material, exact: true }).click();
    await selectFromSearchable(
      adminPage,
      inventoryField(editDialog, 'itemUnit'),
      getInventoryUnitLabel('meter'),
    );
    await inventoryField(editDialog, 'itemInternalSku').fill(`SKU-${world.runId}`);
    await inventoryField(editDialog, 'itemBarcode').fill(`400${world.runId.replace(/\D/g, '').slice(-10)}`);
    await inventoryField(editDialog, 'itemManufacturer').fill('WerkFlow Prüfhersteller');
    await inventoryField(editDialog, 'itemMinimumStock').fill('2');
    await inventoryField(editDialog, 'itemTargetStock').fill('12');
    await inventoryField(editDialog, 'itemDescription').fill('A1 vollständige Artikelbeschreibung');
    await inventoryField(editDialog, 'itemNotes').fill('A1 interne Notiz');
    const billableCheckbox = editDialog.getByRole('checkbox', {
      name: INVENTORY_COPY.billable,
    });
    if (!(await billableCheckbox.isChecked())) await billableCheckbox.click();
    await editDialog.getByRole('button', { name: SHARED_COPY.action.save }).click();
    await expect(editDialog).toHaveCount(0);

    // Supplier number and prices change in their own tabs and save at once.
    await openItemRowAction(adminPage, inventoryRow(adminPage, inventoryItemName), 'edit');
    await setArticleSupplierNumber(
      adminPage,
      editDialog,
      `A1 Lieferant ${world.runId}`,
      `LIEF-${world.runId}`,
    );
    await addArticlePriceFromToday(adminPage, editDialog, {
      kind: 'purchase',
      amount: '12,50',
      shows: '12,50 € je m',
    });
    await addArticlePriceFromToday(adminPage, editDialog, {
      kind: 'sale',
      amount: '24,90',
      shows: '24,90 € je m',
    });
    await closeArticleDialog(editDialog);

    const createDialog = inventoryDialog(adminPage, 'createItem');
    for (const [suffix, type] of [
      ['V', 'consumable'],
      ['W', 'tool'],
      ['G', 'asset'],
    ] as const) {
      await createItemButton(adminPage).click();
      await inventoryField(createDialog, 'itemName').fill(`A1 Typ ${suffix} ${world.runId}`);
      await inventoryField(createDialog, 'itemType').click();
      await adminPage.getByRole('option', { name: INVENTORY_ITEM_TYPE_LABELS[type], exact: true }).click();
      await createDialog.getByRole('button', { name: SHARED_COPY.action.save }).click();
      await expect(createDialog).toHaveCount(0);
    }
    const toolItemName = `A1 Typ W ${world.runId}`;

    await inventoryTab(adminPage, 'locations').click();
    await createLocationButton(adminPage).click();
    const locationDialog = inventoryDialog(adminPage, 'createLocation');
    const vehicleLocation = `A1 Fahrzeug ${world.runId}`;
    await inventoryField(locationDialog, 'locationName').fill(vehicleLocation);
    await inventoryField(locationDialog, 'locationType').click();
    for (const type of ['storage', 'room', 'shelf', 'vehicle', 'other'] as const) {
      await expect(
        adminPage.getByRole('option', { name: INVENTORY_LOCATION_TYPE_LABELS[type], exact: true }),
      ).toBeVisible();
    }
    await adminPage
      .getByRole('option', { name: INVENTORY_LOCATION_TYPE_LABELS.vehicle, exact: true })
      .click();
    await inventoryField(locationDialog, 'locationDescription').fill('Servicefahrzeug Nord');
    await locationDialog.getByRole('button', { name: SHARED_COPY.action.save }).click();
    await expect(locationDialog).toHaveCount(0);
    await expect(pendingLocationStatus(adminPage)).toHaveCount(0);
    await expect(inventoryLocationCard(adminPage, vehicleLocation)).toContainText(
      INVENTORY_LOCATION_TYPE_LABELS.vehicle,
    );

    await adminPage.goto('/inventar');
    await expect(visibleText(adminPage, inventoryItemName)).toBeVisible();
    for (const view of INVENTORY_VIEWS) {
      await inventoryTab(adminPage, view).click();
      await expect(inventoryTab(adminPage, view)).toHaveAttribute('data-state', 'active');
    }
    await inventoryTab(adminPage, 'locations').click();
    await expect(inventoryLocationCard(adminPage, vehicleLocation)).toContainText(
      INVENTORY_LOCATION_TYPE_LABELS.vehicle,
    );
    await inventoryTab(adminPage, 'items').click();
    await itemSearchField(adminPage).fill(inventoryItemName);
    await expect(visibleText(adminPage, inventoryItemName)).toBeVisible();
    await expect(textInDom(adminPage, toolItemName)).toHaveCount(0);
    await itemSearchField(adminPage).fill('');
    await chooseInventoryItemTypeFilter(adminPage, 'tool');
    await expect(visibleText(adminPage, toolItemName)).toBeVisible();
    await expect(textInDom(adminPage, inventoryItemName)).toHaveCount(0);
    await chooseInventoryItemTypeFilter(adminPage, 'all');
    await chooseInventoryItemLocationFilter(adminPage, inventoryLocationName);
    await expect(visibleText(adminPage, inventoryItemName)).toBeVisible();
    await expect(textInDom(adminPage, toolItemName)).toHaveCount(0);

    await chooseInventoryItemLocationFilter(adminPage, INVENTORY_COPY.allLocations);
    const liveItemName = `A1 Inventar Live ${world.runId}`;
    await itemSearchField(adminPage).fill(liveItemName);
    await expect(textInDom(adminPage, liveItemName)).toHaveCount(0);
    await createInventoryItem(bueroPage, { name: liveItemName });
    await expect(visibleText(adminPage, liveItemName)).toBeVisible();
  });

  test('office transfer preserves total stock and shows both places in history', async ({
    adminPage,
    bueroPage,
    world,
  }, testInfo) => {
    const targetName = `Fahrzeug Umlagerung ${world.runId}`;
    const target = await createInventoryLocation(adminPage, { orgId: world.orgId, name: targetName });
    const before = await getInventoryLedgerState(
      world.orgId,
      world.inventory.itemId,
      world.inventory.locationId,
    );
    await bueroPage.goto('/inventar');
    await adminPage.goto('/inventar');
    await captureTransferState(
      adminPage,
      testInfo,
      'before',
      world.inventory.itemName,
      interactionRoot(adminPage),
    );
    const dialog = await openStockTransfer(adminPage, world.inventory.itemName);
    await expect(transferField(dialog, 'from')).toContainText(world.inventory.locationName);
    await selectFromSearchable(adminPage, transferField(dialog, 'to'), targetName);
    await transferField(dialog, 'quantity').fill('0,001');
    await transferField(dialog, 'note').fill('Fahrzeug nachfüllen');
    await expect(dialog).toContainText(TRANSFER_TOTAL_UNCHANGED);
    await captureTransferState(adminPage, testInfo, 'dialog', world.inventory.itemName, dialog);
    await bookStockTransfer(adminPage, dialog);
    const sourceAfter = await getInventoryLedgerState(
      world.orgId,
      world.inventory.itemId,
      world.inventory.locationId,
    );
    const targetAfter = await getInventoryLedgerState(world.orgId, world.inventory.itemId, target.id);
    expect(sourceAfter.quantityOnHand).toBe(before.quantityOnHand - 0.001);
    expect(targetAfter.quantityOnHand).toBe(0.001);
    expect(sourceAfter.quantityOnHand + targetAfter.quantityOnHand).toBe(before.quantityOnHand);
    await expect(inventoryRow(adminPage, world.inventory.itemName)).toContainText(targetName);
    await expect(inventoryRow(bueroPage, world.inventory.itemName)).toContainText(targetName);
    await inventoryTab(adminPage, 'locations').click();
    await expect(inventoryLocationCard(adminPage, targetName)).toContainText(
      (0.001).toLocaleString('de-DE', { maximumFractionDigits: 3 }),
    );
    await inventoryTab(adminPage, 'movements').click();
    const rows = inventoryRow(adminPage, world.inventory.itemName).filter({
      hasText: INVENTORY_MOVEMENT_TYPE_LABELS.transfer_out,
    });
    await expect(rows).toHaveCount(2);
    await captureTransferState(
      adminPage,
      testInfo,
      'history',
      world.inventory.itemName,
      interactionRoot(adminPage),
    );
    for (const row of await rows.all()) {
      await expect(row).toContainText(world.inventory.locationName);
      await expect(row).toContainText(targetName);
    }
  });

  test('employee refills a vehicle and brings stock back without office inventory data', async ({
    adminPage,
    employeePage,
    bueroPage,
    world,
    rolePage,
  }, testInfo) => {
    const receiver = await rolePage('employee');
    await receiver.goto('/inventar');
    await expect(inventoryLocationCard(receiver, world.inventory.locationName)).toBeVisible();
    const targetName = `Fahrzeug Rückgabe ${world.runId}`;
    const target = await createInventoryLocation(adminPage, { orgId: world.orgId, name: targetName });
    await expect(inventoryLocationCard(receiver, targetName)).toBeVisible();
    const before = await getInventoryLedgerState(
      world.orgId,
      world.inventory.itemId,
      world.inventory.locationId,
    );
    await employeePage.goto('/inventar?tab=movements');
    await expect(employeePage.getByRole('tab')).toHaveCount(0);
    for (const name of [
      'Artikel anlegen',
      'Lager anlegen',
      'CSV importieren',
      'Großhandel importieren',
      'Zählen',
    ]) {
      await expect(employeePage.getByRole('button', { name, exact: true })).toHaveCount(0);
    }
    await bueroPage.goto('/inventar?tab=locations');
    const source = inventoryLocationCard(employeePage, world.inventory.locationName);
    await expect(source).toContainText(world.inventory.itemName);
    await captureEmployeeStock(employeePage, testInfo, 'lager', interactionRoot(employeePage));
    const dialog = await openStockTransfer(employeePage, world.inventory.itemName);
    await selectFromSearchable(employeePage, transferField(dialog, 'from'), world.inventory.locationName);
    await expect(transferField(dialog, 'from')).toContainText(world.inventory.locationName);
    await selectFromSearchable(employeePage, transferField(dialog, 'to'), targetName);
    await transferField(dialog, 'quantity').fill('0,001');
    await transferField(dialog, 'note').fill('Fahrzeug auffüllen');
    await captureEmployeeStock(employeePage, testInfo, 'dialog', dialog);
    await bookStockTransfer(employeePage, dialog);
    const targetStock = await getInventoryLedgerState(world.orgId, world.inventory.itemId, target.id);
    expect(targetStock.quantityOnHand).toBe(0.001);
    await expect(inventoryLocationCard(employeePage, targetName)).toContainText(world.inventory.itemName);
    await expect(inventoryLocationCard(bueroPage, targetName)).toContainText(world.inventory.itemName);
    await expect(inventoryLocationCard(bueroPage, targetName)).toContainText(
      formatInventoryQuantity(0.001, 'piece', 3),
    );
    await expect(inventoryLocationCard(receiver, targetName)).toContainText(
      formatInventoryQuantity(0.001, 'piece', 3),
    );
    const returnDialog = await openStockTransfer(employeePage, world.inventory.itemName);
    await selectFromSearchable(employeePage, transferField(returnDialog, 'from'), targetName);
    await selectFromSearchable(employeePage, transferField(returnDialog, 'to'), world.inventory.locationName);
    await transferField(returnDialog, 'quantity').fill('0,001');
    await bookStockTransfer(employeePage, returnDialog);
    expect(
      (await getInventoryLedgerState(world.orgId, world.inventory.itemId, world.inventory.locationId))
        .quantityOnHand,
    ).toBe(before.quantityOnHand);
    expect(
      (await getInventoryLedgerState(world.orgId, world.inventory.itemId, target.id)).quantityOnHand,
    ).toBe(0);
    await expect(inventoryLocationCard(receiver, targetName)).toContainText(
      formatInventoryQuantity(0, 'piece', 3),
    );
    // A safe metadata signal refreshes another employee without granting article reads.
    const signalItem = `Signalartikel Fahrzeug ${world.runId}`;
    await createInventoryItem(adminPage, { name: signalItem, locationName: targetName, initialQuantity: 1 });
    await expect(inventoryLocationCard(receiver, targetName)).toContainText(signalItem);
    const renamedItem = `Rohr für Fahrzeug ${world.runId}`;
    await openItemRowAction(adminPage, inventoryRow(adminPage, signalItem), 'edit');
    const edit = inventoryDialog(adminPage, 'editItem');
    await inventoryField(edit, 'itemName').fill(renamedItem);
    await edit.getByRole('button', { name: SHARED_COPY.action.save }).click();
    await expect(edit).toHaveCount(0);
    await expect(inventoryLocationCard(receiver, targetName)).toContainText(renamedItem);
  });

  test('A1-41: Zu-/Abgang, Negativsperre und nachvollziehbare Bewegung', async ({ adminPage, world }) => {
    const locationName = `A1 Bestandslager ${world.runId}`;
    const itemName = `A1 Bestandsartikel ${world.runId}`;
    const inboundReason = testData`A1 Zugang`;
    const outboundReason = testData`A1 Ausgang`;
    // Each save renders the route once at most (tests/golden/route-renders.json).
    const renders = observeRouteRenders(adminPage, 'a1-inventar');
    await createInventoryLocation(adminPage, { orgId: world.orgId, name: locationName });
    await renders.forSave('item.create', () =>
      createInventoryItem(adminPage, { name: itemName, locationName, initialQuantity: 5 }),
    );
    await adminPage.goto('/inventar');
    const row = inventoryRow(adminPage, itemName);
    const stockDialog = inventoryDialog(adminPage, 'adjustStock');

    await openItemRowAction(adminPage, row, 'adjustStock');
    await inventoryField(stockDialog, 'stockQuantity').fill('2');
    await inventoryField(stockDialog, 'stockReason').fill(inboundReason);
    await renders.forSave('stock.adjust', async () => {
      await stockDialog.getByRole('button', { name: SHARED_COPY.action.save }).click();
      await expect(stockDialog).toHaveCount(0);
    });

    await openItemRowAction(adminPage, row, 'adjustStock');
    await stockDialog.getByRole('button', { name: INVENTORY_COPY.withdraw }).click();
    await inventoryField(stockDialog, 'stockQuantity').fill('1');
    await inventoryField(stockDialog, 'stockReason').fill(outboundReason);
    await stockDialog.getByRole('button', { name: SHARED_COPY.action.save }).click();
    await expect(stockDialog).toHaveCount(0);

    await openItemRowAction(adminPage, row, 'adjustStock');
    await stockDialog.getByRole('button', { name: INVENTORY_COPY.withdraw }).click();
    await inventoryField(stockDialog, 'stockQuantity').fill('999');
    await inventoryField(stockDialog, 'stockReason').fill('A1 Negativtest');
    await stockDialog.getByRole('button', { name: SHARED_COPY.action.save }).click();
    await expect(stockDialog.getByText(INVENTORY_COPY.insufficientStock)).toBeVisible();
    await stockDialog.getByRole('button', { name: SHARED_COPY.action.cancel }).click();

    await inventoryTab(adminPage, 'movements').click();
    const inboundMovement = inventoryRow(adminPage, itemName).filter({
      hasText: INVENTORY_MOVEMENT_TYPE_LABELS.stock_in,
    });
    // Whole-row cells in column order: Zeitpunkt, Artikel, Von, Nach,
    // Bewegung, Vorher, Menge, Danach, Person, Grund; „Von“ or „Nach“ names the Lager. Run id and time stay in
    // their own cells, so a quantity cannot match them. The person is the
    // signed-in admin, whatever the world names them; „—“ means nobody.
    const bookedBySomeone = /^[^—]+$/;
    await expect(inboundMovement.getByRole('cell')).toHaveText([
      /\d{4}/,
      itemName,
      INVENTORY_COPY.movementSource.external,
      locationName,
      INVENTORY_MOVEMENT_TYPE_LABELS.stock_in,
      '5',
      `+${formatInventoryQuantity(2, 'piece')}`,
      '7',
      bookedBySomeone,
      inboundReason,
    ]);
    const outboundMovement = inventoryRow(adminPage, itemName).filter({
      hasText: INVENTORY_MOVEMENT_TYPE_LABELS.stock_out,
    });
    await expect(outboundMovement.getByRole('cell')).toHaveText([
      /\d{4}/,
      itemName,
      locationName,
      INVENTORY_COPY.movementTarget.correctionOut,
      INVENTORY_MOVEMENT_TYPE_LABELS.stock_out,
      '7',
      `−${formatInventoryQuantity(1, 'piece')}`,
      '6',
      bookedBySomeone,
      outboundReason,
    ]);
  });

  test('A1-43: CSV-Import zeigt die Wirkung vor dem Buchen, lehnt eine unbekannte Einheit ab und warnt vor einer Wiederholung', async ({
    adminPage,
    world,
  }) => {
    const importedItem = `A1 CSV Artikel ${world.runId}`;
    const rejectedItem = `A1 CSV Fass ${world.runId}`;
    const importedLocation = `A1 CSV Lager ${world.runId}`;
    const importedCategory = testData`A1 Kategorie`;
    const importedSupplier = testData`A1 CSV Lieferant`;
    const file = {
      name: `a1-import-${world.runId}.csv`,
      mimeType: 'text/csv',
      buffer: Buffer.from(
        `Bezeichnung;Gruppe;Ort;Anbieter;Menge;Einheit\n${importedItem};${importedCategory};${importedLocation};${importedSupplier};4;Stück\n${rejectedItem};${importedCategory};${importedLocation};;2;Fass`,
      ),
    };
    await adminPage.goto('/inventar');
    await (await openInventoryRareAction(adminPage, 'importCsv')).click();
    const dialog = inventoryDialog(adminPage, 'importCsv');
    await inventoryImportFileInput(dialog).setInputFiles(file);
    const mappings = {
      name: 'Bezeichnung',
      categoryName: 'Gruppe',
      locationName: 'Ort',
      supplierName: 'Anbieter',
      quantity: 'Menge',
      unit: 'Einheit',
    } as const;
    for (const [field, header] of Object.entries(mappings)) {
      await selectFromSearchable(adminPage, inventoryImportColumnPicker(dialog, field), header);
    }
    await expect(csvImportRepeatChecked(dialog)).toBeVisible();
    await csvImportButtonOf(dialog, 'importPreview').click();
    // The preview names each row's effect; nothing is booked yet.
    const newItemRow = csvImportRow(dialog, importedItem);
    await expect(newItemRow).toContainText(`+${formatInventoryQuantity(4, 'piece')} in ${importedLocation}`);
    await expect(newItemRow).toContainText(INVENTORY_COPY.importNewLocation);
    await expect(csvImportRow(dialog, rejectedItem)).toContainText(INVENTORY_COPY.importUnknownUnit('Fass'));
    await csvImportButtonOf(dialog, 'importBook').click();
    // The result keeps the rejected row and offers it as a report.
    await expect(csvImportRow(dialog, rejectedItem)).toBeVisible();
    const download = adminPage.waitForEvent('download');
    await csvImportButtonOf(dialog, 'importReport').click();
    expect((await download).suggestedFilename()).toBe(`a1-import-${world.runId}-hinweise.csv`);
    await csvImportButtonOf(dialog, 'importDone').click();
    await expect(dialog).toHaveCount(0);
    const importedRow = inventoryRow(adminPage, importedItem);
    await expect(importedRow).toContainText(importedCategory);
    await expect(importedRow).toContainText(importedLocation);
    // „Bestand“, with what is reserved below it, and „Verfügbar“.
    const four = formatInventoryQuantity(4, 'piece');
    for (const name of [`${four} ${formatInventoryQuantity(0, 'piece')} reserviert`, four])
      await expect(importedRow.getByRole('cell', { name, exact: true })).toHaveCount(1);
    await openItemRowAction(adminPage, importedRow, 'edit');
    const itemDialog = inventoryDialog(adminPage, 'editItem');
    await expect(inventoryField(itemDialog, 'itemCategory')).toContainText(importedCategory);
    // The imported supplier is the article's first, preferred supplier.
    await expect(await articleSupplierRow(itemDialog, importedSupplier)).toContainText(
      ARTICLE_PREFERRED_SUPPLIER,
    );
    await closeArticleDialog(itemDialog);
    await inventoryTab(adminPage, 'locations').click();
    await expect(visibleText(adminPage, importedLocation)).toBeVisible();
    await inventoryTab(adminPage, 'movements').click();
    const initialMovement = inventoryRow(adminPage, importedItem);
    await expect(initialMovement).toContainText(INVENTORY_MOVEMENT_TYPE_LABELS.initial_count);
    await expect(initialMovement.getByRole('cell', { name: '0', exact: true })).toBeVisible();
    await expect(
      initialMovement.getByRole('cell', { name: `+${formatInventoryQuantity(4, 'piece')}`, exact: true }),
    ).toBeVisible();
    await expect(initialMovement.getByRole('cell', { name: '4', exact: true })).toBeVisible();

    // The same file again warns before its preview, and the user decides.
    await (await openInventoryRareAction(adminPage, 'importCsv')).click();
    const repeatDialog = inventoryDialog(adminPage, 'importCsv');
    await inventoryImportFileInput(repeatDialog).setInputFiles(file);
    await expect(repeatDialog).toContainText(INVENTORY_COPY.importRepeatWarning);
    await expect(csvImportButtonOf(repeatDialog, 'importRepeatConfirm')).toBeVisible();
  });
});
