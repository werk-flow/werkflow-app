import { expect, type Locator } from '@playwright/test';
import type { DialogOpenerId } from '../../../../lib/testing/selection/dialog-inventory';
import { seedDoNotContactPolicy } from '../../../golden/support/db/customers';
import { seedJob } from '../../../golden/support/db/work';
import { hydratedAndSettled } from '../../../golden/support/steps/interaction';
import { shiftIsoDate } from '../../../golden/support/plantafel';
import { seedSiteAccessJob } from '../site-access-fixtures';
import {
  addContactButton,
  addCustomerButton,
  addPreferenceButton,
  addSiteButton,
  communicationPreferenceDialog,
  communicationSettingsButton,
  communicationSettingsDialog,
  conditionsDialog,
  paymentTermsButton,
  paymentTermsDialog,
  contactWarningDialog,
  createFollowUpButton,
  customerActionsButton,
  customerContactDialog,
  customerArchiveConfirmation,
  customerArchiveMenuItem,
  customerContactLink,
  customerCreateDialog,
  customerDeleteConfirmation,
  customerDeleteMenuItem,
  customerDetailFieldLabel,
  customerDetailsRegion,
  customerEditDialog,
  customerFactEditButton,
  customerRowActionsButton,
  customerRowArchiveItem,
  customerRowDeleteItem,
  customerRowEditItem,
  customerSiteDialog,
  followUpDialog,
  setConditionsButton,
  siteRolesButton,
  siteRolesDialog,
} from '../../../golden/support/steps/customers';
import { workListFilterSheet, workListFilterToggle } from '../../../golden/support/steps/work-list';
import {
  metadataDiscardConfirmation,
  metadataField,
  openMenuItem,
} from '../../../golden/support/steps/shared';
import {
  plannedDateControl,
  plannedDateRemovalConfirmation,
} from '../../../golden/support/steps/work-detail';
import type { DialogOpener } from '../dialog-opener';
import { layoutNames, prepareLayoutDetails } from '../layout-fixtures';
import { surfaceFixture, type SurfaceContext } from '../surface-fixtures';
import { openSurface } from '../surface-routes';
import { worldName } from '../../../../lib/testing/seed-world-plan';

/** The phone number of the contact whose call conflicts with the customer's do-not-contact instruction. */
const GUARDED_CONTACT_PHONE = '030 5550123';

/** Opens the list menu of the layout customer (its row, or its card on a phone) and returns the item. */
async function customerListMenuItem({ page, world }: SurfaceContext, item: Locator): Promise<Locator> {
  await prepareLayoutDetails(world);
  await page.reload();
  return openMenuItem(customerRowActionsButton(page, layoutNames(world).client), item);
}

/** The header search: the sidebar's field-like button on the desktop, the header icon on a phone. */
const globalSearchOpener: DialogOpener = {
  trigger: async ({ page }) => page.getByRole('button', { name: 'Suchen', exact: true }),
  layer: (page) => page.getByRole('dialog', { name: 'Suchen', exact: true }),
};

export const CUSTOMERS_OPENERS = {
  'customers.search-office': globalSearchOpener,
  'customers.search-field': globalSearchOpener,
  // The office review of an open access proposal: the „Zugang prüfen“ task in
  // Aufgaben links to the customer page, which opens it. The opener's control
  // stays behind on the Aufgaben page, so focus returns to the page.
  'customers.site-access-review': {
    trigger: async ({ page, world }) => {
      await seedSiteAccessJob(world, 'open');
      await page.reload();
      await hydratedAndSettled(page);
      return page.getByRole('link', { name: /^Zugangshinweis von .+ prüfen$/ }).first();
    },
    layer: (page) => page.getByRole('dialog', { name: /^Zugang zu .+ prüfen$/ }),
    returnFocus: ({ page }) => page.locator('body'),
  },
  'customers.create': {
    trigger: async ({ page }) => addCustomerButton(page),
    layer: customerCreateDialog,
  },
  'customers.list-delete': {
    trigger: (context) => customerListMenuItem(context, customerRowDeleteItem(context.page)),
    layer: customerDeleteConfirmation,
    returnFocus: ({ page, world }) => customerRowActionsButton(page, layoutNames(world).client),
  },
  'customers.list-archive': {
    trigger: (context) => customerListMenuItem(context, customerRowArchiveItem(context.page)),
    layer: customerArchiveConfirmation,
    returnFocus: ({ page, world }) => customerRowActionsButton(page, layoutNames(world).client),
  },
  'customers.edit': {
    trigger: (context) => customerListMenuItem(context, customerRowEditItem(context.page)),
    layer: customerEditDialog,
    returnFocus: ({ page, world }) => customerRowActionsButton(page, layoutNames(world).client),
  },
  'customers.detail-edit': {
    trigger: async ({ page }) => {
      await customerActionsButton(page).click();
      return customerRowEditItem(page);
    },
    layer: customerEditDialog,
    returnFocus: ({ page }) => customerActionsButton(page),
  },
  'customers.delete': {
    trigger: async ({ page }) => {
      await customerActionsButton(page).click();
      return customerDeleteMenuItem(page);
    },
    layer: customerDeleteConfirmation,
    returnFocus: ({ page }) => customerActionsButton(page),
  },
  'customers.archive': {
    trigger: async ({ page }) => {
      await customerActionsButton(page).click();
      return customerArchiveMenuItem(page);
    },
    layer: customerArchiveConfirmation,
    returnFocus: ({ page }) => customerActionsButton(page),
  },
  'customers.contact': {
    trigger: async ({ page }) => addContactButton(page),
    layer: customerContactDialog,
  },
  'customers.site': {
    trigger: async ({ page }) => addSiteButton(page),
    layer: customerSiteDialog,
  },
  'customers.site-roles': {
    trigger: async ({ page }) => siteRolesButton(page),
    layer: siteRolesDialog,
  },
  'customers.conditions': {
    trigger: async ({ page }) => setConditionsButton(page),
    layer: conditionsDialog,
  },
  'customers.payment-terms': {
    trigger: async ({ page }) => paymentTermsButton(page),
    layer: paymentTermsDialog,
  },
  'customers.communication-settings': {
    trigger: async ({ page }) => communicationSettingsButton(page),
    layer: communicationSettingsDialog,
  },
  'customers.preference': {
    trigger: async ({ page }) => addPreferenceButton(page),
    layer: communicationPreferenceDialog,
  },
  'customers.follow-up': {
    trigger: async ({ page }) => createFollowUpButton(page),
    layer: followUpDialog,
  },
  // The customer's own work list keeps its filter bar.
  'customers.work-filter-sheet': {
    trigger: async ({ page }) => workListFilterToggle(page.getByRole('main')).first(),
    layer: workListFilterSheet,
    viewport: { width: 375, height: 812 },
  },
  // A do-not-contact instruction makes the call link ask first; the check is a
  // read, and the warning opens before anything is written.
  'customers.contact-guard': {
    trigger: async ({ page, world }) => {
      const { clientId } = await prepareLayoutDetails(world);
      await surfaceFixture(world, 'customers.do-not-contact', () =>
        seedDoNotContactPolicy({
          orgId: world.orgId,
          actorId: world.users.admin.id,
          clientId,
          contact: { name: worldName('Layout Ansprechpartner', world.runId), phone: GUARDED_CONTACT_PHONE },
          instruction: 'Bitte nur nach schriftlicher Terminabsprache anrufen.',
        }),
      );
      await page.reload();
      const link = customerContactLink(page, GUARDED_CONTACT_PHONE);
      await expect(link).toBeVisible();
      return link;
    },
    layer: contactWarningDialog,
  },
  // Unsaved changes in one row, then the pencil of another row asks before discarding them.
  'shared.metadata-discard': {
    trigger: async ({ page, world }) => {
      const details = customerDetailsRegion(page);
      const name = customerDetailFieldLabel('name');
      await customerFactEditButton(details, name).click();
      await metadataField(details, name)
        .getByRole('textbox')
        .fill(`${layoutNames(world).client} geändert`);
      return customerFactEditButton(details, customerDetailFieldLabel('phone'));
    },
    layer: metadataDiscardConfirmation,
  },
  // Only the job's planned date asks before saving (removing it). The layout
  // job is unplanned, so the opener seeds its own planned job, far from the
  // business week so the planning views of the world stay as they are, and
  // opens that job's page.
  'shared.metadata-confirm': {
    trigger: async ({ page, world, businessDate }) => {
      const title = worldName('Layout Wartung mit geplantem Datum', world.runId);
      const jobNumber = await surfaceFixture(world, 'shared.planned-job', async () => {
        const number = `AUF-${world.runId}-LAYOUT-DATUM`;
        await seedJob({
          orgId: world.orgId,
          actorId: world.users.admin.id,
          jobNumber: number,
          title,
          plannedDate: shiftIsoDate(businessDate, 120),
        });
        return number;
      });
      await openSurface(page, { route: `/auftraege/${jobNumber}`, heading: title });
      await plannedDateControl(page, 'edit').click();
      await plannedDateControl(page, 'clear').click();
      return plannedDateControl(page, 'save');
    },
    layer: plannedDateRemovalConfirmation,
  },
} satisfies Partial<Record<DialogOpenerId, DialogOpener>>;
