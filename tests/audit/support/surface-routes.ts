import { calculateInvoice } from '../../../lib/invoicing/calculate';
import { pdfCarrying } from '../../../lib/invoicing/fixtures/e-invoice-pdf';
import { STANDARD_RATE_INVOICE } from '../../../lib/invoicing/fixtures/reference-invoices';
import { toEn16931 } from '../../../lib/invoicing/to-en16931';
import { nextSupplierRegistration, uploadInvoices, uploadLayer } from './invoice-steps';
import { dismissDialog } from '../../golden/support/steps/interaction';
import { surfaceFixture } from './surface-fixtures';
import { formatPeriod } from '../../../lib/time-accounts/presentation';
import { expect, type Page } from '@playwright/test';
import type {
  DynamicPhoneRoute,
  InventoriedRoute,
} from '../../../lib/testing/selection/mobile-route-inventory';
import { seedSentPhotoCase } from '../../golden/support/db/photo-cases';
import {
  periodPreparationButton,
  submitPeriodMonth,
  periodOpenLinks,
  PERIOD_COPY,
} from '../../golden/support/steps/time-area';
import type { TestWorld } from '../../golden/support/world';
import { prepareMaintenanceContract } from './maintenance-contract-fixture';
import { layoutNames, prepareLayoutDetails } from './layout-fixtures';
import { AUDIT_BASKET_TITLE, AUDIT_ORDER_TITLE, ensureAuditBasket, ensureAuditOrder } from './order-fixtures';
import { ensurePhotoCases } from './photo-case-fixtures';

/** A concrete page of the route inventory, with the heading that proves its record loaded. */
export type SurfaceDestination = { route: string; heading?: string };

const DYNAMIC_ROUTES: ReadonlySet<string> = new Set<DynamicPhoneRoute>([
  '/automationen/[caseId]',
  '/kunden/[clientId]',
  '/anfragen/[requestId]',
  '/angebote/[offerId]',
  '/rechnungen/eingang/[supplierInvoiceId]',
  '/rechnungen/[invoiceId]',
  '/rechnungen/buchhaltung/[monat]',
  '/auftraege/[jobNumber]',
  '/mitarbeiter/[userId]',
  '/auftraege/[jobNumber]/uebergabe',
  '/auftraege/projekt/[projectNumber]',
  '/auftraege/projekt/[projectNumber]/uebergabe',
  '/auftraege/projekt/[projectNumber]/[jobNumber]',
  '/auftraege/projekt/[projectNumber]/[jobNumber]/uebergabe',
  '/auftraege/uebergaben/[targetType]/[targetId]',
  '/auftraege/abrechnung/[targetType]/[targetId]',
  '/service/anlagen/[equipmentNumber]',
  '/service/faelle/[caseNumber]',
  '/service/wartung/vertraege/[coverageNumber]',
  '/zeiterfassung/perioden/[periodId]',
  '/inventar/zaehlung/[countId]',
  '/inventar/bestellungen/[orderId]',
  '/inventar/warenkoerbe/[basketId]',
]);

function isDynamicRoute(route: InventoriedRoute): route is DynamicPhoneRoute {
  return DYNAMIC_ROUTES.has(route);
}

/** Resolves an inventoried route or detail pattern to the page the audit opens in this world. */
export async function surfaceDestination(
  route: InventoriedRoute,
  page: Page,
  world: TestWorld,
  businessDate: string,
): Promise<SurfaceDestination> {
  // Without the release the address does not exist. Only a run that audits this page gives it to the world, so the
  // visual references keep the sidebar of an organization without it.
  if (route === '/automationen') await ensurePhotoCases(world);
  return isDynamicRoute(route) ? detailDestination(route, page, world, businessDate) : { route };
}

/** Uploads one incoming invoice into the organization the page is signed in to, which need not be the world's own. */
async function incomingRecordDestination(
  page: Page,
  world: TestWorld,
  organizationId: string,
): Promise<{ route: string; heading: string }> {
  const heading = 'Haustechnik Sonnenberg und Partner GmbH';
  const id = await surfaceFixture(world, `incoming.record.${organizationId}`, async () => {
    const draft = STANDARD_RATE_INVOICE;
    const xml = toEn16931(
      calculateInvoice({
        ...draft,
        number: 'RE-' + crypto.randomUUID().slice(0, 8),
        seller: { ...draft.seller, name: heading },
        delivery: { kind: 'date', date: '2026-11-10' },
        paymentTerms: { ...draft.paymentTerms, discount: null },
        lines: draft.lines.slice(1, 2),
      }),
    );
    const buffer = Buffer.from(await pdfCarrying(xml, { zugferd: true }));
    await openSurface(page, { route: '/rechnungen/eingang' });
    const [saved] = await Promise.all([
      nextSupplierRegistration(page, organizationId),
      uploadInvoices(page, ['Lieferung.pdf'], { mimeType: 'application/pdf', buffer }),
    ]);
    const layer = uploadLayer(page);
    await expect(layer).toContainText('1 Rechnung ist aufgenommen.');
    await dismissDialog(layer);
    return saved.supplier_invoice_id;
  });
  return { route: '/rechnungen/eingang/' + id, heading };
}

export async function openIncomingRecord(
  page: Page,
  world: TestWorld,
  organizationId: string,
): Promise<void> {
  await openSurface(page, await incomingRecordDestination(page, world, organizationId));
}

const SENT_CUSTOMER = 'Familie Brandstetter';

/** A case that was sent with two photos, one of them not readable, beside the seeded customers. */
async function ensureSentPhotoCase(world: TestWorld): Promise<{ id: string; customer: string }> {
  await ensurePhotoCases(world);
  const id = await surfaceFixture(world, 'settings.sent-photo-case', () =>
    seedSentPhotoCase(world, {
      customer: SENT_CUSTOMER,
      requestNumber: 'ANF-2026-0901',
      details: 'Die Heizung geht immer wieder aus.\n\nWas geht nicht? Heizung und Wasser',
      photos: [
        { slot: 'geraet', readability: 'lesbar' },
        { slot: 'typenschild', readability: 'unscharf' },
      ],
    }),
  );
  return { id, customer: SENT_CUSTOMER };
}

export async function detailDestination(
  pattern: DynamicPhoneRoute,
  page: Page,
  world: TestWorld,
  businessDate: string,
): Promise<{ route: string; heading: string }> {
  if (pattern === '/rechnungen/eingang/[supplierInvoiceId]')
    return incomingRecordDestination(page, world, world.orgId);
  if (pattern === '/automationen/[caseId]') {
    // A sent case: the page with every section and action.
    const { id, customer } = await ensureSentPhotoCase(world);
    return { route: `/automationen/${id}`, heading: customer };
  }
  if (pattern === '/service/wartung/vertraege/[coverageNumber]') {
    const { coverageNumber: number } = await prepareMaintenanceContract(world);
    return { route: `/service/wartung/vertraege/${number}`, heading: `Wartungsvertrag ${number}` };
  }
  if (pattern === '/zeiterfassung/perioden/[periodId]') {
    await page.goto('/zeiterfassung/perioden');
    const content = page.getByRole('main').locator('[data-page-body]');
    await expect(periodPreparationButton(page)).toBeVisible();
    // The reopening dialog also prepares an earlier month in this world.
    const open = periodOpenLinks(content).filter({ hasText: formatPeriod(businessDate) });
    if ((await open.count()) === 0) {
      // Use the real preparation boundary to obtain a calculated period with
      // employee rows and findings, rather than fabricating protected snapshots.
      // Seeded personnel starts in the business month. The default previous
      // month would produce an empty result and leave the mobile result cards unobserved.
      const month = businessDate.slice(0, 7);
      await submitPeriodMonth(page, month);
      // Successful preparation redirects directly to the saved period.
      await expect(page).toHaveURL(/\/zeiterfassung\/perioden\/[0-9a-f-]{36}$/);
      return { route: new URL(page.url()).pathname, heading: PERIOD_COPY.monthlyResults };
    }
    await expect(open).toHaveCount(1);
    const route = await open.getAttribute('href');
    if (!route?.startsWith('/zeiterfassung/perioden/'))
      throw new Error('Period preparation did not expose its exact saved detail route.');
    return { route, heading: PERIOD_COPY.monthlyResults };
  }
  if (pattern === '/inventar/zaehlung/[countId]') {
    // The first Lager's count, opened through „Zählen“ as the office does.
    await page.goto('/inventar?tab=locations');
    const start = page.getByRole('button', { name: /zählen$/ }).first();
    const place = (await start.getAttribute('aria-label'))?.replace(/ zählen$/, '');
    await start.click();
    await expect(page).toHaveURL(/\/inventar\/zaehlung\/[0-9a-f-]{36}$/);
    return { route: new URL(page.url()).pathname, heading: `Zählung: ${place}` };
  }
  if (pattern === '/inventar/bestellungen/[orderId]')
    return {
      route: `/inventar/bestellungen/${(await ensureAuditOrder(world)).id}`,
      heading: AUDIT_ORDER_TITLE,
    };
  if (pattern === '/inventar/warenkoerbe/[basketId]')
    return {
      route: `/inventar/warenkoerbe/${(await ensureAuditBasket(world)).id}`,
      heading: AUDIT_BASKET_TITLE,
    };
  const details = await prepareLayoutDetails(world);
  const names = layoutNames(world);
  switch (pattern) {
    case '/kunden/[clientId]':
      return { route: `/kunden/${details.clientId}`, heading: names.client };
    case '/anfragen/[requestId]':
      return { route: `/anfragen/${details.requestId}`, heading: names.request };
    case '/mitarbeiter/[userId]':
      return {
        route: `/mitarbeiter/${world.users.employee.id}`,
        heading: `${world.users.employee.firstName} ${world.users.employee.lastName}`,
      };
    case '/service/anlagen/[equipmentNumber]':
      return { route: `/service/anlagen/${details.equipmentNumber}`, heading: names.equipment };
    case '/service/faelle/[caseNumber]':
      return { route: `/service/faelle/${details.caseNumber}`, heading: names.serviceCase };
    case '/auftraege/[jobNumber]':
      return { route: `/auftraege/${details.jobNumber}`, heading: names.job };
    case '/auftraege/[jobNumber]/uebergabe':
      return { route: `/auftraege/${details.jobNumber}/uebergabe`, heading: names.job };
    case '/auftraege/projekt/[projectNumber]':
      return { route: `/auftraege/projekt/${details.projectNumber}`, heading: names.project };
    case '/auftraege/projekt/[projectNumber]/uebergabe':
      return { route: `/auftraege/projekt/${details.projectNumber}/uebergabe`, heading: names.project };
    case '/auftraege/projekt/[projectNumber]/[jobNumber]':
      return {
        route: `/auftraege/projekt/${details.projectNumber}/${details.nestedJobNumber}`,
        heading: names.nestedJob,
      };
    case '/auftraege/projekt/[projectNumber]/[jobNumber]/uebergabe':
      return {
        route: `/auftraege/projekt/${details.projectNumber}/${details.nestedJobNumber}/uebergabe`,
        heading: names.nestedJob,
      };
    case '/angebote/[offerId]':
      return { route: `/angebote/${details.offerId}`, heading: names.offer };
    case '/rechnungen/buchhaltung/[monat]':
      return { route: '/rechnungen/buchhaltung/2025-11', heading: 'November 2025' };
    case '/rechnungen/[invoiceId]':
      // A draft has no number: its page is titled „Rechnungsentwurf“.
      return { route: `/rechnungen/${details.invoiceId}`, heading: 'Rechnungsentwurf' };
    case '/auftraege/uebergaben/[targetType]/[targetId]':
      return { route: `/auftraege/uebergaben/auftrag/${details.jobId}`, heading: names.job };
    case '/auftraege/abrechnung/[targetType]/[targetId]':
      return { route: `/auftraege/abrechnung/auftrag/${details.jobId}`, heading: names.job };
  }
}

/**
 * Opens the page and waits until it is usable: the URL is the requested one,
 * the page title and the record heading are visible, the page body holds
 * content and no skeleton is left.
 */
export async function openSurface(page: Page, destination: SurfaceDestination): Promise<void> {
  await page.goto(destination.route);
  await expect(page).toHaveURL((url) => decodeURIComponent(url.pathname + url.search) === destination.route);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const content = page.getByRole('main').locator('[data-page-body]');
  await expect(content).toBeVisible();
  await expect(content.locator('[data-slot="skeleton"]:visible')).toHaveCount(0);
  await expect(content).not.toHaveText('');
  if (destination.heading)
    await expect(page.getByRole('heading', { name: destination.heading, exact: true })).toBeVisible();
}
