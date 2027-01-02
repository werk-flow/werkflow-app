import { expect } from '@playwright/test';
import type { DialogOpenerId } from '../../../../lib/testing/selection/dialog-inventory';
import {
  answerNextFileChooserWithAvatar,
  createOrganizationDialog,
  deleteOrganizationButton,
  deleteOrganizationConfirmation,
  joinOrganizationDialog,
  profileAvatarDialog,
  profileAvatarUploadButton,
  openCreateOrganizationAction,
  openJoinOrganizationAction,
  shownOrganizationSwitcher,
} from '../../../golden/support/steps/organization';
import {
  addDelegationButton,
  changeResponsibilityButton,
  onboardingTemplateButton,
  onboardingTemplateDialog,
  responsibilityCard,
  responsibilityChangeDialog,
  responsibilityDelegationDialog,
} from '../../../golden/support/steps/personnel';
import { seedWerkflowSubscription } from '../../../golden/support/db/werkflow-billing';
import {
  cancelSubscriptionButton,
  cancelSubscriptionConfirmation,
} from '../../../golden/support/steps/werkflow-billing';
import {
  SEEDED_WHOLESALER,
  seedWholesalerConnection,
} from '../../../golden/support/db/wholesaler-connections';
import { seedRefusedClockStart } from '../../../golden/support/db/attention';
import { refusedPhoneWorkEntry } from '../../../golden/support/steps/attention';
import {
  askCustomerButton,
  askCustomerDialog,
  casePdfButton,
  casePdfDialog,
  casePdfTrigger,
  newPhotoLinkButton,
  newPhotoLinkDialog,
  openPhotoCaseDeletion,
  photoCaseDeletion,
  photoCaseMenuButton,
  photoCaseReminderButton,
  photoCaseRow,
  photoLinkDialog,
  photoLinkMessageButton,
} from '../../../golden/support/steps/automations';
import { makeReminderDue, REMINDED_CUSTOMER } from '../../../golden/support/db/photo-cases';
import { ensureFurtherRequest } from '../photo-case-round-fixtures';
import type { DialogOpener } from '../dialog-opener';
import { surfaceFixture } from '../surface-fixtures';
import { layoutNames, prepareLayoutDetails } from '../layout-fixtures';
import { openSurface } from '../surface-routes';

/** The responsibility whose card the settings openers use; every card has both dialogs. */
const RESPONSIBILITY = 'time_approval';

export const SETTINGS_OPENERS = {
  'settings.customer-number': {
    trigger: async ({ page, world }) => {
      await prepareLayoutDetails(world);
      await page.getByRole('textbox', { name: 'Kunde oder Debitorennummer' }).fill(layoutNames(world).client);
      return page.getByRole('button', { name: 'Nummer eintragen' });
    },
    layer: (page) => page.getByRole('dialog', { name: 'Debitorennummer eintragen' }),
  },
  'settings.areas': {
    trigger: async ({ page }) => page.getByRole('button', { name: 'Einstellungsbereiche' }),
    layer: (page) => page.getByRole('dialog', { name: 'Einstellungsbereiche' }),
    viewport: { width: 375, height: 812 },
  },
  'settings.avatar': {
    // The dialog opens on a chosen file. The upload button opens the native
    // file chooser, which the page answers with a small PNG, so Enter on the
    // button walks the real keyboard path to the crop dialog.
    trigger: async ({ page }) => {
      answerNextFileChooserWithAvatar(page);
      return profileAvatarUploadButton(page);
    },
    layer: profileAvatarDialog,
  },
  // /aufgaben belongs to this sweep (lib/testing/selection/surface-groups.ts).
  'settings.refused-phone-work': {
    trigger: async ({ page, world, route }) => {
      const { employee } = world.users;
      await surfaceFixture(world, 'settings.refused-phone-work', () =>
        seedRefusedClockStart(world, employee),
      );
      await openSurface(page, { route });
      return refusedPhoneWorkEntry(page, 'Stempelzeit', `${employee.firstName} ${employee.lastName}`);
    },
    layer: (page) => page.getByRole('dialog', { name: /^Stempelzeit von / }),
  },
  // The action leaves with the switcher's list, so the focus goes back to the switcher.
  'settings.create-org': {
    trigger: ({ page }) => openCreateOrganizationAction(page),
    layer: createOrganizationDialog,
    returnFocus: ({ page }) => shownOrganizationSwitcher(page),
  },
  'settings.join-org': {
    trigger: ({ page }) => openJoinOrganizationAction(page),
    layer: joinOrganizationDialog,
    returnFocus: ({ page }) => shownOrganizationSwitcher(page),
  },
  'settings.delete-org': {
    trigger: async ({ page }) => {
      const button = deleteOrganizationButton(page);
      await expect(button).toBeEnabled();
      return button;
    },
    layer: deleteOrganizationConfirmation,
  },
  'settings.onboarding-template': {
    trigger: async ({ page }) => {
      const button = onboardingTemplateButton(page);
      await expect(button).toBeEnabled();
      return button;
    },
    layer: onboardingTemplateDialog,
  },
  'settings.responsibility': {
    trigger: async ({ page }) => changeResponsibilityButton(responsibilityCard(page, RESPONSIBILITY)),
    layer: (page) => responsibilityChangeDialog(page, RESPONSIBILITY),
  },
  // The confirmation needs a running subscription: the page offers no cancel without one.
  'settings.billing-cancel': {
    trigger: async ({ page, world, route }) => {
      await seedWerkflowSubscription(world, { cancelAtPeriodEnd: false });
      await openSurface(page, { route });
      return cancelSubscriptionButton(page);
    },
    layer: cancelSubscriptionConfirmation,
  },
  'settings.wholesaler-remove': {
    trigger: async ({ page, world, route }) => {
      await seedWholesalerConnection({ organizationId: world.orgId, adminId: world.users.admin.id });
      await openSurface(page, { route });
      return page.getByRole('button', { name: 'Zugang entfernen', exact: true });
    },
    layer: (page) =>
      page.getByRole('alertdialog', { name: `Zugang zu ${SEEDED_WHOLESALER.name} entfernen?`, exact: true }),
  },
  'settings.photo-link': {
    trigger: async ({ page }) => newPhotoLinkButton(page),
    layer: newPhotoLinkDialog,
  },
  // A link of three days without a photo: the customer's row offers „Erinnern“.
  'settings.photo-link-reminder': {
    trigger: async ({ page, world, route }) => {
      await makeReminderDue(world);
      await openSurface(page, { route });
      return photoCaseReminderButton(page, REMINDED_CUSTOMER);
    },
    layer: (page) => photoLinkDialog(page, REMINDED_CUSTOMER),
    prepareLayer: async (layer) => expect(photoLinkMessageButton(layer, 'WhatsApp')).toBeVisible(),
    returnFocus: ({ page }) => photoCaseRow(page, REMINDED_CUSTOMER),
  },
  'settings.photo-case-delete': {
    trigger: async ({ page }) => {
      await photoCaseMenuButton(page, REMINDED_CUSTOMER).click();
      return page.getByRole('menuitem', { name: 'Löschen', exact: true });
    },
    layer: (page) => photoCaseDeletion(page, REMINDED_CUSTOMER),
    returnFocus: ({ page }) => photoCaseMenuButton(page, REMINDED_CUSTOMER),
  },
  'settings.photo-case-page-delete': {
    trigger: ({ page }) => openPhotoCaseDeletion(page),
    layer: (page) => page.getByRole('alertdialog', { name: /^(Anfrage von|Link für) „.+“ löschen\?$/ }),
    returnFocus: ({ page }) => page.getByRole('button', { name: 'Weitere Aktionen', exact: true }),
  },
  'settings.photo-case-ask': {
    trigger: async ({ page }) => askCustomerButton(page),
    layer: askCustomerDialog,
  },
  // On a phone „Als PDF“ stands in the menu, which then takes the focus back.
  'settings.photo-case-pdf': {
    trigger: ({ page }) => casePdfTrigger(page),
    layer: casePdfDialog,
    returnFocus: ({ page }) => casePdfButton(page),
  },
  // Only a case that waits for its customer again offers the way back.
  'settings.photo-case-withdraw': {
    trigger: async ({ page, world, route }) => {
      await ensureFurtherRequest(world, route);
      await openSurface(page, { route });
      return page.getByRole('button', { name: 'Anforderung zurücknehmen', exact: true });
    },
    layer: (page) => page.getByRole('alertdialog', { name: 'Anforderung zurücknehmen?', exact: true }),
  },
  'settings.delegation': {
    trigger: async ({ page }) => addDelegationButton(responsibilityCard(page, RESPONSIBILITY)),
    layer: (page) => responsibilityDelegationDialog(page, RESPONSIBILITY),
  },
} satisfies Partial<Record<DialogOpenerId, DialogOpener>>;
