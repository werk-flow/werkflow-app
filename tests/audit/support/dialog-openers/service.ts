import { expect, type Locator, type Page } from '@playwright/test';
import { addLocalMonthsClamped } from '@werkflow/domain/berlin';
import type { DialogOpenerId } from '../../../../lib/testing/selection/dialog-inventory';
import { seedCustomer } from '../../../golden/support/db/customers';
import {
  seedCompletedMaintenanceVisit,
  seedMaintenanceVisitJob,
} from '../../../golden/support/db/maintenance-visits';
import {
  seedInstalledEquipment,
  seedInstalledEquipmentReplacement,
  seedMaintenanceCoverage,
  seedMaintenancePlan,
  seedServiceCase,
  seedServiceCaseJobLink,
} from '../../../golden/support/db/service';
import { seedRunningOnCallShift } from '../../../golden/support/db/on-call';
import { seedJob, seedPublishedWorkTemplate, seedWorkReportDraft } from '../../../golden/support/db/work';
import {
  chooseUnresolvedWithReturn,
  equipmentArchiveButton,
  equipmentCorrectionButton,
  equipmentCreateButton,
  equipmentMenuButton,
  equipmentReplaceButton,
  equipmentSourceButton,
  equipmentStateButton,
  equipmentWorkLinkButton,
  maintenanceCoverageAction,
  maintenanceCoverageDocumentsLayer,
  maintenanceCoverageRow,
  maintenanceDueActionDialog,
  maintenanceDueRowAction,
  maintenanceDueRowNaming,
  maintenancePlanActionDialog,
  maintenancePlanCardAction,
  maintenancePlanCreateButton,
  maintenanceSearchUrl,
  maintenanceTab,
  serviceCaseEvidenceButton,
  serviceCaseFollowUpButton,
  serviceCaseRelationButton,
  serviceDialog,
} from '../../../golden/support/steps/service';
import {
  maintenanceCoverageCreateEntry,
  serviceCaseCaptureButton,
  serviceHeaderMenu,
} from '../../../golden/support/steps/service-area';
import {
  onCallDialog,
  onCallEndConfirmation,
  onCallHeaderButton,
  onCallRowButton,
  onCallRowMenuItem,
} from '../../../golden/support/steps/on-call';
import type { TestWorld } from '../../../golden/support/world';
import type { DialogOpener } from '../dialog-opener';
import {
  COMPLETED_VISITS_PATH,
  completedVisitRow,
  createServiceReportButton,
  deliverServiceReportButton,
  serviceReportDeliveryDialog,
  serviceReportEmailStepButton,
} from '../service-report-steps';
import { surfaceFixture, type SurfaceContext } from '../surface-fixtures';
import { seedMaintenanceBillingVisit } from '../../../golden/support/db/maintenance-billing';
import { worldName } from '../../../../lib/testing/seed-world-plan';

/** The rows these openers seed beside the layout fixtures; the run id keeps them unique. */
function serviceAuditNames(world: TestWorld) {
  return {
    site: 'Heizzentrale im Keller',
    maintenanceClient: worldName('Layout Wartungskunde', world.runId),
    maintenanceEquipment: worldName('Layout Gasbrennwertkessel', world.runId),
    maintenanceTemplate: worldName('Layout Jahreswartung', world.runId),
    coverageReference: `LAYOUT-WARTUNG-${world.runId}`,
    replacementClient: worldName('Layout Anlagentausch Kunde', world.runId),
    replaceableClient: worldName('Layout Gerätetausch Kunde', world.runId),
    replaceableEquipment: worldName('Layout Gaskessel vor dem Tausch', world.runId),
    replacedEquipment: worldName('Layout Ersetzter Wärmeerzeuger', world.runId),
    evidenceClient: worldName('Layout Servicenachweis Kunde', world.runId),
    evidenceCase: worldName('Layout Servicefall mit Arbeitsnachweis', world.runId),
    visitClient: worldName('Layout Wartungsbesuch Kunde', world.runId),
    visitJobNumber: `LAYOUT-WARTUNG-BESUCH-${world.runId}`,
  };
}

/** A customer with one work site, the owner every seeded service record needs. */
async function seedServiceCustomer(
  world: TestWorld,
  name: string,
): Promise<{ clientId: string; siteId: string }> {
  const site = serviceAuditNames(world).site;
  const customer = await seedCustomer({
    orgId: world.orgId,
    actorId: world.users.admin.id,
    name,
    sites: [{ name: site, street: 'Wartungsweg 12', postalCode: '10115', city: 'Berlin', isPrimary: true }],
  });
  const siteId = customer.siteIds.get(site);
  if (!siteId) throw new Error(`Seeded customer ${name} has no work site.`);
  return { clientId: customer.clientId, siteId };
}

/**
 * One customer site with an equipment, a coverage and an active plan whose
 * first due date lies a month after the business date. Returns the coverage
 * number.
 */
function prepareMaintenance({ world, businessDate }: SurfaceContext): Promise<string> {
  return surfaceFixture(world, 'service.maintenance', async () => {
    const names = serviceAuditNames(world);
    const actor = { orgId: world.orgId, actorId: world.users.admin.id };
    const { clientId, siteId } = await seedServiceCustomer(world, names.maintenanceClient);
    const equipment = await seedInstalledEquipment({
      ...actor,
      clientId,
      siteId,
      name: names.maintenanceEquipment,
    });
    const template = await seedPublishedWorkTemplate({
      ...actor,
      name: names.maintenanceTemplate,
      targetType: 'job',
      items: [{ content: 'Anlage fachgerecht warten' }],
    });
    const coverage = await seedMaintenanceCoverage({
      ...actor,
      clientId,
      siteId,
      reference: names.coverageReference,
      validFrom: businessDate,
      validUntil: addLocalMonthsClamped(businessDate, 12),
    });
    await seedMaintenancePlan({
      ...actor,
      clientId,
      siteId,
      templateVersionId: template.versionId,
      equipmentIds: [equipment.id],
      effectiveFromDate: businessDate,
      firstDueDate: addLocalMonthsClamped(businessDate, 1),
      intervalMonths: 6,
      businessDate,
    });
    return coverage.coverageNumber;
  });
}

/**
 * An equipment whose active plan belongs to a Wartungsvertrag, the state in
 * which the replace dialog ends the plan by default. Returns the equipment number.
 */
function prepareReplaceableEquipment(
  { world, businessDate }: SurfaceContext,
  fixture: `service.${string}` = 'service.replaceable-equipment',
): Promise<string> {
  return surfaceFixture(world, fixture, async () => {
    const names = serviceAuditNames(world);
    const actor = { orgId: world.orgId, actorId: world.users.admin.id };
    const { clientId, siteId } = await seedServiceCustomer(world, names.replaceableClient);
    const equipment = await seedInstalledEquipment({
      ...actor,
      clientId,
      siteId,
      name: names.replaceableEquipment,
    });
    const template = await seedPublishedWorkTemplate({
      ...actor,
      name: names.maintenanceTemplate,
      targetType: 'job',
      items: [{ content: 'Anlage fachgerecht warten' }],
    });
    const coverage = await seedMaintenanceCoverage({
      ...actor,
      clientId,
      siteId,
      reference: `${names.coverageReference}-TAUSCH`,
      validFrom: businessDate,
      validUntil: addLocalMonthsClamped(businessDate, 12),
    });
    await seedMaintenancePlan({
      ...actor,
      clientId,
      siteId,
      templateVersionId: template.versionId,
      equipmentIds: [equipment.id],
      effectiveFromDate: businessDate,
      firstDueDate: addLocalMonthsClamped(businessDate, 2),
      intervalMonths: 12,
      businessDate,
      coverageId: coverage.id,
    });
    return equipment.equipmentNumber;
  });
}

/** A fresh replacement per opening, because a saved replacement cannot be repeated. */
async function replacementSubmit(context: SurfaceContext): Promise<Locator> {
  const number = await prepareReplaceableEquipment(context, `service.renewal-${crypto.randomUUID()}`);
  const trigger = await onDetail(context.page, `/service/anlagen/${number}`, equipmentReplaceButton);
  await trigger.click();
  const dialog = serviceDialog(context.page, 'equipmentReplace');
  await dialog.getByRole('textbox', { name: 'Bezeichnung', exact: false }).fill('Neuer Gasbrennwertkessel');
  await dialog
    .getByRole('textbox', { name: 'Grund der Änderung', exact: false })
    .fill('Gerät defekt, durch Nachfolger ersetzt');
  return dialog.getByRole('button', { name: 'Nachfolger anlegen', exact: true });
}

async function renewalOffer(context: SurfaceContext): Promise<Locator> {
  await (await replacementSubmit(context)).click();
  const result = context.page.getByRole('dialog', { name: 'Anlage ersetzt', exact: true });
  return result.getByRole('button', { name: 'Neuen Wartungsvertrag anlegen', exact: true });
}

/**
 * A plan whose first due item has a visit job with a work report, so its row
 * can be completed. Returns the visit job's number.
 */
function prepareMaintenanceVisit({ world, businessDate }: SurfaceContext): Promise<string> {
  return surfaceFixture(world, 'service.maintenance-visit', async () => {
    const names = serviceAuditNames(world);
    const actor = { orgId: world.orgId, actorId: world.users.admin.id };
    const { clientId, siteId } = await seedServiceCustomer(world, names.visitClient);
    await seedMaintenanceVisitJob({
      ...actor,
      clientId,
      siteId,
      equipmentName: names.maintenanceEquipment,
      templateName: `${names.maintenanceTemplate} Besuch`,
      jobNumber: names.visitJobNumber,
      performedWork: 'Brenner geprüft, Umwälzpumpe läuft nicht an.',
      businessDate,
    });
    return names.visitJobNumber;
  });
}

/**
 * A completed visit with its filed Servicebericht on the Wartung page:
 * „Servicebericht erstellen“ files it on the first open, later opens find it.
 * Returns the row's „Versenden“.
 */
async function deliverableServiceReport({ page, world, businessDate }: SurfaceContext): Promise<Locator> {
  const planNumber = await surfaceFixture(world, 'service.report-delivery', async () => {
    const visit = await seedCompletedMaintenanceVisit({
      orgId: world.orgId,
      actorId: world.users.admin.id,
      customerName: worldName('Layout Berichtskunde', world.runId),
      jobNumber: `LAYOUT-BERICHT-${world.runId}`,
      businessDate,
    });
    return visit.planNumber;
  });
  await page.goto(COMPLETED_VISITS_PATH);
  const row = completedVisitRow(page, planNumber);
  const deliver = deliverServiceReportButton(row);
  await expect(deliver.or(createServiceReportButton(row))).toBeVisible();
  if (!(await deliver.isVisible())) await createServiceReportButton(row).click();
  await expect(deliver).toBeVisible();
  return deliver;
}

/** A fresh completed visit per billing dialog, searched by its job number. */
async function billingAction(context: SurfaceContext, action: string): Promise<Locator> {
  const jobNumber = worldName(`Layout Abrechnung ${action}`, context.world.runId);
  await surfaceFixture(context.world, `service.billing-${action}`, async () => {
    const visit = await seedMaintenanceBillingVisit({
      orgId: context.world.orgId,
      actorId: context.world.users.admin.id,
      customerName: jobNumber,
      jobNumber,
      businessDate: context.businessDate,
      settled: action === 'Zurücknehmen',
    });
    return visit.planNumber;
  });
  await context.page.goto(
    `/service/wartung?q=${encodeURIComponent(jobNumber)}${action === 'Zurücknehmen' ? '&billingState=settled' : ''}`,
  );
  await context.page.getByRole('tab', { name: 'Abrechnung', exact: false }).click();
  return context.page.getByRole('button', { name: action, exact: true });
}

/** Opens the maintenance workspace searched for the seeded customer, on one of its tabs. */
async function openSeededMaintenance(
  context: SurfaceContext,
  tab: 'due' | 'plans' | 'coverages',
): Promise<void> {
  await prepareMaintenance(context);
  await context.page.goto(maintenanceSearchUrl(serviceAuditNames(context.world).maintenanceClient));
  if (tab !== 'due') await maintenanceTab(context.page, tab).click();
}

/**
 * A replaced equipment: its terminal action offers the correction and its
 * state allows archiving. Returns the predecessor's equipment number.
 */
function prepareReplacedEquipment(world: TestWorld): Promise<string> {
  return surfaceFixture(world, 'service.replaced-equipment', async () => {
    const names = serviceAuditNames(world);
    const actor = { orgId: world.orgId, actorId: world.users.admin.id };
    const { clientId, siteId } = await seedServiceCustomer(world, names.replacementClient);
    const predecessor = await seedInstalledEquipment({
      ...actor,
      clientId,
      siteId,
      name: names.replacedEquipment,
    });
    await seedInstalledEquipmentReplacement({
      ...actor,
      predecessorId: predecessor.id,
      inactiveReason: 'Kessel ist außer Betrieb.',
      successorName: `${names.replacedEquipment} Nachfolger`,
      successorSerialNumber: `LAYOUT-${world.runId}-NACHFOLGER`,
      reason: 'Kessel wurde getauscht.',
    });
    return predecessor.equipmentNumber;
  });
}

/**
 * A service case with a job of its site and a work report on that job, the
 * state in which the evidence section offers a link. Returns the case number.
 */
function prepareEvidenceCase(world: TestWorld): Promise<string> {
  return surfaceFixture(world, 'service.evidence-case', async () => {
    const names = serviceAuditNames(world);
    const actor = { orgId: world.orgId, actorId: world.users.admin.id };
    const { clientId, siteId } = await seedServiceCustomer(world, names.evidenceClient);
    const jobId = await seedJob({
      ...actor,
      clientId,
      siteId,
      jobNumber: `AUF-${world.runId}-SERVICE`,
      title: worldName('Layout Störungseinsatz', world.runId),
    });
    await seedWorkReportDraft({
      ...actor,
      jobId,
      title: 'Arbeitsbericht zur Störung',
      performedWork: 'Brenner gereinigt und Zündung geprüft.',
    });
    const serviceCase = await seedServiceCase({
      ...actor,
      clientId,
      siteId,
      summary: names.evidenceCase,
      statement: 'Die Heizung fällt morgens aus.',
    });
    await seedServiceCaseJobLink({ ...actor, serviceCaseId: serviceCase.id, jobId });
    return serviceCase.caseNumber;
  });
}

/** Opens a seeded detail page and waits until the trigger is usable. */
async function onDetail(
  page: Page,
  route: string,
  target: Locator | ((page: Page) => Promise<Locator>),
): Promise<Locator> {
  await page.goto(route);
  const trigger = typeof target === 'function' ? await target(page) : target;
  await expect(trigger).toBeEnabled();
  return trigger;
}

/** One running shift of the employee, which the handover, the history and the end need. Returns its id. */
function prepareRunningShift({ world }: SurfaceContext): Promise<string> {
  return surfaceFixture(world, 'service.on-call-running', () =>
    seedRunningOnCallShift({
      orgId: world.orgId,
      actorId: world.users.admin.id,
      memberUserId: world.users.employee.id,
      label: 'Heizung',
      handoverNote: 'Schlüssel liegt im Fahrzeug.',
    }),
  );
}

/** Opens the row menu of the running shift and returns the item. */
async function rowMenuItem(context: SurfaceContext, action: 'end' | 'history') {
  const shiftId = await prepareRunningShift(context);
  await context.page.goto('/service/bereitschaft');
  await onCallRowButton(context.page, shiftId, 'rowActions').click();
  return onCallRowMenuItem(context.page, action);
}

export const SERVICE_OPENERS = {
  'service.on-call-plan': {
    trigger: async ({ page }) => onCallHeaderButton(page, 'plan'),
    layer: (page) => onCallDialog(page, 'plan'),
  },
  'service.on-call-change': {
    trigger: async (context) => {
      const shiftId = await prepareRunningShift(context);
      await context.page.goto('/service/bereitschaft');
      return onCallRowButton(context.page, shiftId, 'change');
    },
    layer: (page) => onCallDialog(page, 'change'),
  },
  'service.on-call-handover': {
    trigger: async (context) => {
      await prepareRunningShift(context);
      await context.page.goto('/service/bereitschaft');
      return onCallHeaderButton(context.page, 'handOver');
    },
    layer: (page) => onCallDialog(page, 'handOver'),
  },
  'service.on-call-history': {
    trigger: (context) => rowMenuItem(context, 'history'),
    layer: (page) => onCallDialog(page, 'history'),
    returnFocus: ({ page }) => page.getByRole('button', { name: 'Aktionen öffnen' }).first(),
  },
  'service.on-call-end': {
    trigger: (context) => rowMenuItem(context, 'end'),
    layer: onCallEndConfirmation,
    returnFocus: ({ page }) => page.getByRole('button', { name: 'Aktionen öffnen' }).first(),
  },
  'service.equipment-form': {
    trigger: async ({ page }) => equipmentCreateButton(page),
    layer: (page) => serviceDialog(page, 'equipmentCreate'),
  },
  'service.equipment-replace': {
    trigger: async (context) =>
      onDetail(
        context.page,
        `/service/anlagen/${await prepareReplaceableEquipment(context)}`,
        equipmentReplaceButton,
      ),
    layer: (page) => serviceDialog(page, 'equipmentReplace'),
    returnFocus: ({ page }) => equipmentMenuButton(page),
  },
  'service.replacement-result': {
    trigger: replacementSubmit,
    layer: (page) => page.getByRole('dialog', { name: 'Anlage ersetzt', exact: true }),
    // Closing the saved result navigates to the successor; its submit no longer exists.
    returnFocus: ({ page }) =>
      page.locator('body').filter({
        has: page.getByRole('heading', { name: 'Neuer Gasbrennwertkessel', exact: true }),
        visible: true,
      }),
  },
  'service.replacement-contract': {
    trigger: renewalOffer,
    layer: (page) => serviceDialog(page, 'coverageCreate'),
  },
  'service.replacement-plan': {
    trigger: async (context) => {
      await (await renewalOffer(context)).click();
      const contract = serviceDialog(context.page, 'coverageCreate');
      await expect(
        contract.getByRole('textbox', { name: 'Vertragsnummer im Altsystem', exact: false }),
      ).toHaveValue('');
      return contract.getByRole('button', { name: 'Vertrag speichern', exact: true });
    },
    layer: (page) => serviceDialog(page, 'planCreate'),
    // The contract is already saved. Cancelling the plan returns to its resume offer.
    returnFocus: ({ page }) =>
      page
        .getByRole('dialog', { name: 'Anlage ersetzt', exact: true })
        .getByRole('button', { name: 'Wartungsplan anlegen', exact: true }),
  },
  'service.equipment-state': {
    trigger: async ({ page }) => equipmentStateButton(page),
    layer: (page) => serviceDialog(page, 'equipmentState'),
  },
  'service.equipment-work-link': {
    trigger: async ({ page }) => equipmentWorkLinkButton(page),
    layer: (page) => serviceDialog(page, 'equipmentWorkLink'),
  },
  'service.equipment-source': {
    trigger: async ({ page }) => equipmentSourceButton(page),
    layer: (page) => serviceDialog(page, 'equipmentSource'),
  },
  'service.equipment-correction': {
    trigger: async ({ page, world }) =>
      onDetail(page, `/service/anlagen/${await prepareReplacedEquipment(world)}`, equipmentCorrectionButton),
    layer: (page) => serviceDialog(page, 'equipmentCorrection'),
    returnFocus: ({ page }) => equipmentMenuButton(page),
  },
  'service.equipment-archive': {
    trigger: async ({ page, world }) =>
      onDetail(page, `/service/anlagen/${await prepareReplacedEquipment(world)}`, equipmentArchiveButton),
    layer: (page) => serviceDialog(page, 'equipmentArchive'),
    returnFocus: ({ page }) => equipmentMenuButton(page),
  },
  'service.case-form': {
    trigger: async ({ page }) => serviceCaseCaptureButton(page),
    layer: (page) => serviceDialog(page, 'caseCreate'),
  },
  'service.case-relation': {
    trigger: async ({ page }) => serviceCaseRelationButton(page),
    layer: (page) => serviceDialog(page, 'caseRelation'),
  },
  'service.case-follow-up': {
    trigger: async ({ page }) => {
      const button = serviceCaseFollowUpButton(page);
      await expect(button).toBeEnabled();
      return button;
    },
    layer: (page) => serviceDialog(page, 'followUp'),
  },
  'service.case-evidence': {
    trigger: async ({ page, world }) =>
      onDetail(page, `/service/faelle/${await prepareEvidenceCase(world)}`, serviceCaseEvidenceButton(page)),
    layer: (page) => serviceDialog(page, 'caseEvidence'),
  },
  'service.coverage': {
    trigger: async ({ page }) => maintenanceCoverageCreateEntry(page),
    layer: (page) => serviceDialog(page, 'coverageCreate'),
    returnFocus: ({ page }) => serviceHeaderMenu(page),
  },
  'service.plan': {
    trigger: async ({ page }) => maintenancePlanCreateButton(page),
    layer: (page) => serviceDialog(page, 'planCreate'),
  },
  'service.due-action': {
    trigger: async (context) => {
      await openSeededMaintenance(context, 'due');
      const row = maintenanceDueRowNaming(context.page, serviceAuditNames(context.world).maintenanceClient);
      return maintenanceDueRowAction(row, 'createJob');
    },
    layer: maintenanceDueActionDialog,
  },
  // The completion of a visit that ended not done, with the Mängel and the
  // next step it then asks for.
  'service.due-completion': {
    confirmDiscard: true,
    trigger: async (context) => {
      await prepareMaintenanceVisit(context);
      const client = serviceAuditNames(context.world).visitClient;
      await context.page.goto(maintenanceSearchUrl(client));
      // Without an appointment the row offers „Termin planen“; the dialog then switches to completion.
      return maintenanceDueRowAction(maintenanceDueRowNaming(context.page, client), 'schedule');
    },
    layer: maintenanceDueActionDialog,
    prepareLayer: async (layer, page) => chooseUnresolvedWithReturn(page, layer),
  },
  'service.plan-action': {
    mainView: { tab: 'plans' },
    trigger: async (context) => {
      await openSeededMaintenance(context, 'plans');
      return maintenancePlanCardAction(
        context.page,
        serviceAuditNames(context.world).maintenanceClient,
        'pause',
      );
    },
    layer: (page) => maintenancePlanActionDialog(page, 'pause'),
  },
  'service.plan-contract': {
    mainView: { tab: 'plans' },
    trigger: async (context) => {
      await openSeededMaintenance(context, 'plans');
      return maintenancePlanCardAction(
        context.page,
        serviceAuditNames(context.world).maintenanceClient,
        'contract',
      );
    },
    layer: (page) => maintenancePlanActionDialog(page, 'contract'),
  },
  'service.coverage-follow-up': {
    mainView: { tab: 'coverages' },
    trigger: async (context) => {
      await openSeededMaintenance(context, 'coverages');
      const row = maintenanceCoverageRow(context.page, serviceAuditNames(context.world).coverageReference);
      return maintenanceCoverageAction(row, 'followUp');
    },
    layer: (page) => serviceDialog(page, 'followUp'),
  },
  'service.coverage-documents': {
    mainView: { tab: 'coverages' },
    trigger: async (context) => {
      await openSeededMaintenance(context, 'coverages');
      const row = maintenanceCoverageRow(context.page, serviceAuditNames(context.world).coverageReference);
      return maintenanceCoverageAction(row, 'documents');
    },
    // The title names the coverage number; the search leaves one coverage on screen.
    layer: maintenanceCoverageDocumentsLayer,
  },
  'service.billing-sykasoft': {
    mainView: { tab: 'billing' },
    trigger: (context) => billingAction(context, 'In Sykasoft abgerechnet'),
    layer: (page) => page.getByRole('dialog'),
  },
  'service.billing-exempt': {
    mainView: { tab: 'billing' },
    trigger: (context) => billingAction(context, 'Nicht abrechnen'),
    layer: (page) => page.getByRole('dialog'),
  },
  'service.billing-reverse': {
    mainView: { tab: 'billing' },
    trigger: (context) => billingAction(context, 'Zurücknehmen'),
    layer: (page) => page.getByRole('dialog'),
  },
  'service.report-delivery': {
    trigger: deliverableServiceReport,
    layer: serviceReportDeliveryDialog,
    // The sends are read once the dialog opens.
    prepareLayer: async (layer) => expect(serviceReportEmailStepButton(layer)).toBeEnabled(),
  },
  // The email step: recipient, subject and text before „Senden“.
  'service.report-delivery-email': {
    trigger: deliverableServiceReport,
    layer: serviceReportDeliveryDialog,
    prepareLayer: async (layer) => {
      await serviceReportEmailStepButton(layer).click();
      await expect(layer.getByRole('textbox', { name: 'Empfänger' })).toBeVisible();
    },
  },
} satisfies Partial<Record<DialogOpenerId, DialogOpener>>;
