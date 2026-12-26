import { test } from '../support/fixtures';
import { MANAGER_PHONE_ROUTES } from '../../../lib/testing/selection/mobile-route-inventory';
import { surfaceTests } from '../../../lib/testing/selection/surface-groups';
import { auditSurfaceTest } from '../support/surface-audit';
import { SERVICE_OPENERS } from '../support/dialog-openers/service';
import { expectServiceDialogContracts } from '../support/service-dialog-contracts';
import { openSurface } from '../support/surface-routes';
import { hydratedAndSettled } from '../../golden/support/steps/interaction';
import { serviceDialogForms } from '../../golden/support/steps/service-area';

// Rendered audit of the service pages (werkflow-design, "Checklist"): every page in
// both themes, every in-page tab at every width and every dialog at 1280, 768
// and 375 px with axe and its keyboard path. The inventories in
// lib/testing/selection/ name the pages, tabs and dialogs. Tag: @AUDIT-LAYOUT-SURFACES.

test.describe('@AUDIT-LAYOUT-SURFACES service: tabs and dialogs fit, pass axe and keep their keyboard path', () => {
  for (const piece of surfaceTests('service')) {
    test(piece.title, async ({ adminPage, world, businessDate }) => {
      await auditSurfaceTest({ page: adminPage, role: 'admin', world, businessDate }, piece, SERVICE_OPENERS);
    });
  }

  for (const route of MANAGER_PHONE_ROUTES.filter((page) => serviceDialogForms(page).length > 0)) {
    test(`admin ${route}: create dialogs submit by keyboard and keep their save button in view on a phone`, async ({
      adminPage,
    }) => {
      await adminPage.setViewportSize({ width: 375, height: 812 });
      await openSurface(adminPage, { route });
      await hydratedAndSettled(adminPage);
      await expectServiceDialogContracts(adminPage, route);
    });
  }
});
