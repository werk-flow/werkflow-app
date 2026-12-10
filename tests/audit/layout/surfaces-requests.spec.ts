import { test } from '../support/fixtures';
import { surfaceTests } from '../../../lib/testing/selection/surface-groups';
import { auditSurfaceTest } from '../support/surface-audit';
import { REQUESTS_OPENERS } from '../support/dialog-openers/requests';

// Rendered audit of the requests pages (werkflow-design, "Checklist"): every page in
// both themes, every in-page tab at every width and every dialog at 1280, 768
// and 375 px with axe and its keyboard path. The inventories in
// lib/testing/selection/ name the pages, tabs and dialogs. Tag: @AUDIT-LAYOUT-SURFACES.

test.describe('@AUDIT-LAYOUT-SURFACES requests: tabs and dialogs fit, pass axe and keep their keyboard path', () => {
  for (const piece of surfaceTests('requests')) {
    test(piece.title, async ({ adminPage, world, businessDate }) => {
      await auditSurfaceTest(
        { page: adminPage, role: 'admin', world, businessDate },
        piece,
        REQUESTS_OPENERS,
      );
    });
  }
});
