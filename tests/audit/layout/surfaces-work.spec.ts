import { test } from '../support/fixtures';
import { surfaceTests } from '../../../lib/testing/selection/surface-groups';
import { auditSurfaceTest } from '../support/surface-audit';
import { INVENTORY_OPENERS } from '../support/dialog-openers/inventory';
import { TIME_OPENERS } from '../support/dialog-openers/time';
import { WORK_OPENERS } from '../support/dialog-openers/work';

// Rendered audit of the work pages (werkflow-design, "Checklist"): every page in
// both themes, every in-page tab at every width and every dialog at 1280, 768
// and 375 px with axe and its keyboard path. The inventories in
// lib/testing/selection/ name the pages, tabs and dialogs. Tag: @AUDIT-LAYOUT-SURFACES.

test.describe('@AUDIT-LAYOUT-SURFACES work: tabs and dialogs fit, pass axe and keep their keyboard path', () => {
  for (const piece of surfaceTests('work')) {
    test(piece.title, async ({ adminPage, world, businessDate }) => {
      await auditSurfaceTest({ page: adminPage, role: 'admin', world, businessDate }, piece, {
        ...INVENTORY_OPENERS,
        ...TIME_OPENERS,
        ...WORK_OPENERS,
      });
    });
  }
});
