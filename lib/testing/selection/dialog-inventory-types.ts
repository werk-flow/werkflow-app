import type { InventoriedRoute, SurfaceRole } from './mobile-route-inventory';

// The shape of the dialog inventory's entries (dialog-inventory.ts), apart
// from the inventory itself, so the list keeps its room under the module cap.

export type DialogAudit = {
  route: InventoriedRoute;
  role: SurfaceRole;
  /** The opener in `tests/audit/support/dialog-openers.ts`, named `<area>.<dialog>`. */
  opener: string;
  /** The dialog's own tabs by their `value`, opened and measured one after another. */
  tabs?: readonly string[];
};

/**
 * Why a dialog cannot be opened in the audit world. A dialog that opens only
 * after a server warning or with special data is opened with that data; it is
 * never skipped for being hard to reach.
 */
type DialogSkipReason =
  /** It renders only on a page outside the app shell and the route inventory. */
  | 'outside-inventoried-pages'
  /** It is a placeholder whose open state is always false. */
  | 'never-opens'
  /** It renders only in an organization released for WerkFlow KI, which the audit world's is not. */
  | 'released-organization-only';

export type DialogInventoryEntry =
  | { audits: readonly DialogAudit[] }
  | { skip: DialogSkipReason; note: string };
