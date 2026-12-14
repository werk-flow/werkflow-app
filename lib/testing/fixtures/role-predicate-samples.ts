// Real Server Actions that each role rule of lib/ui/role-prechecks.ts guards,
// with an input that passes their parsing, one per server path the rule's
// refusal takes (a wrapper, a reached guard, an inline check). The fixture
// role-predicate-boundaries.ts drives each as every role the predicate
// refuses; lib/org/role-predicates.test.ts proves each is still guarded by
// its rule, so a sample cannot drift from what it stands for.
import type { ExportReference } from '@/lib/ui/action-prechecks';
import { ORGANIZATION_A } from './action-boundary-world';

export type RolePredicateSample = ExportReference & {
  readonly rule: string;
  readonly args: readonly unknown[];
};

const SOME_ID = '40000000-0000-4000-8000-0000000000f1';

export const ROLE_PREDICATE_SAMPLES: readonly RolePredicateSample[] = [
  // office-work: canDoOfficeWork, or the isManagerOrAbove it computes.
  {
    rule: 'office-work',
    module: 'lib/org/join-request-actions.ts',
    exportName: 'approveOrganizationJoinRequest',
    args: [SOME_ID],
  },
  {
    rule: 'office-work',
    module: 'lib/inventory/catalog-actions.ts',
    exportName: 'getInventoryOverview',
    args: [],
  },
  {
    rule: 'office-work',
    module: 'lib/service-cases/actions.ts',
    exportName: 'getServiceCaseDetailByNumber',
    args: ['SF-2026-0001'],
  },
  { rule: 'office-work', module: 'lib/clients/actions.ts', exportName: 'getClientDetail', args: [SOME_ID] },
  {
    rule: 'office-work',
    module: 'lib/dispatch/actions.ts',
    exportName: 'cancelDispatch',
    args: [SOME_ID, 'Der Kunde hat abgesagt.'],
  },
  {
    rule: 'office-work',
    module: 'lib/ai/memory/actions.ts',
    exportName: 'decideOrganizationMemoryProposal',
    args: [{ organizationId: ORGANIZATION_A, proposalId: SOME_ID, approve: true }],
  },
  // administration: canAdminister.
  {
    rule: 'administration',
    module: 'lib/org-export/actions.ts',
    exportName: 'startOrganizationExport',
    args: [],
  },
  {
    rule: 'administration',
    module: 'lib/ai/settings-actions.ts',
    exportName: 'setAiEnabled',
    args: [{ organizationId: ORGANIZATION_A, enabled: true }],
  },
  {
    rule: 'administration',
    module: 'lib/qualifications/actions.ts',
    exportName: 'setApprenticeWarningEnabled',
    args: [true],
  },
  {
    rule: 'administration',
    module: 'lib/time-tracking/review-actions.ts',
    exportName: 'getPendingChangeRequests',
    args: [ORGANIZATION_A],
  },
  {
    rule: 'administration',
    module: 'lib/werkflow-billing/billing-actions.ts',
    exportName: 'openWerkflowInvoice',
    args: [ORGANIZATION_A, SOME_ID],
  },
];
