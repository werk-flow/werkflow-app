import type { ExportReference } from '@/lib/ui/action-prechecks';
import type { OrgRole } from '@/lib/roles';

/**
 * The role rules the server refuses by, each owned by one pure predicate
 * (`lib/<domain>/can-*.ts`). The server's refusal asks the predicate, directly
 * or through the action context field the predicate computes, and a view that
 * offers a guarded action asks it too: a forbidden action is not offered
 * (werkflow-design, "No silent failures"). `lib/conventions/role-prechecks.test.ts`
 * derives each rule's guarded actions from the server's refusal branches and
 * holds their views to this table; `lib/ui/forbidden-action-baseline.json`
 * lists the views that still offer one to a refused role.
 */
export type RolePrecheck = {
  readonly rule: string;
  readonly predicate: ExportReference;
  /** The `ActionContext` field `lib/org/action-context.ts` computes with the predicate. */
  readonly contextField: string | null;
  /** Roles the predicate refuses; `lib/org/role-predicates.test.ts` drives the real actions as each. */
  readonly refusedRoles: readonly OrgRole[];
  /** Props a view receives from a parent that asked the predicate. */
  readonly props: readonly string[];
  /** Reviewed view files, each with the reason it needs no own check. */
  readonly exempt: Readonly<Record<string, string>>;
};

const BILLING_REVIEW = 'components/auftraege/billing/billing-review-content.tsx';
const BILLING_REVIEW_REASON =
  "Renders only inside BillingReviewPage, which redirects on readBillingReview's not_authorized before a control shows.";
const ADMIN_SECTION_REASON =
  'Renders only on an adminOnly settings section: readSettingsSectionMembership sends Büro and employees to their profile first.';

export const ROLE_PRECHECKS: readonly RolePrecheck[] = [
  {
    rule: 'office-work',
    predicate: { module: 'lib/org/can-do-office-work.ts', exportName: 'canDoOfficeWork' },
    contextField: 'isManagerOrAbove',
    refusedRoles: ['employee'],
    props: ['isManagerOrAbove', 'isAdminOrManager', 'isManager', 'isOffice', 'canProposeAdjustments'],
    exempt: {
      [BILLING_REVIEW]: BILLING_REVIEW_REASON,
      'components/rechnungen/invoice-from-step-button.tsx': BILLING_REVIEW_REASON,
      'components/aufgaben/use-refused-phone-settlement.ts':
        'Settles only entries of the office sets, which readAttentionFirstSets reads for nobody else: a field worker has no entry to settle.',
      'components/settings/ki-organization-memory.tsx':
        'Renders only on the managersOnly Organisation settings section: readSettingsSectionMembership sends employees to their profile first.',
    },
  },
  {
    rule: 'administration',
    predicate: { module: 'lib/org/can-administer.ts', exportName: 'canAdminister' },
    contextField: null,
    refusedRoles: ['buero', 'employee'],
    props: ['isAdmin', 'canAdministerAccess'],
    exempt: {
      'components/settings/billing/billing-invoices-card.tsx': ADMIN_SECTION_REASON,
      'components/settings/billing/billing-subscription-card.tsx': ADMIN_SECTION_REASON,
      'components/settings/organization-export/organization-export-card.tsx': ADMIN_SECTION_REASON,
      'components/settings/organization-export/use-export-builder.ts': ADMIN_SECTION_REASON,
    },
  },
];
