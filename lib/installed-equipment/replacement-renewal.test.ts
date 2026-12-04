import { describe, expect, test } from 'bun:test';

import {
  renewedContractSelection,
  renewedContractFields,
  renewedPlanSchedule,
  replacementRenewals,
} from './replacement-renewal';
import type {
  EquipmentReplacementContract,
  EquipmentReplacementPlan,
  EquipmentReplacementPlanAction,
} from './types';

const contract: EquipmentReplacementContract = {
  id: 'coverage-1',
  coverageNumber: 'WV-2026-001',
  clientId: 'client-1',
  siteId: null,
  description: 'Jährliche Kesselwartung',
  operationalNote: 'Schlüssel beim Hausmeister',
};

function plan(id: string, overrides: Partial<EquipmentReplacementPlan> = {}): EquipmentReplacementPlan {
  return {
    id,
    planNumber: `WPL-2026-${id}`,
    version: 1,
    status: 'active',
    templateName: 'Heizungswartung',
    nextDueDate: '2027-03-31',
    coversOtherEquipment: false,
    terms: {
      templateVersionId: 'template-version-1',
      intervalMonths: 12,
      dueWindowBeforeDays: 14,
      dueWindowAfterDays: 14,
      plannedDurationMinutes: 90,
      nextDueBasis: 'planned_due_date',
      operationalInstructions: null,
    },
    contract,
    ...overrides,
  };
}

describe('the renewal offer', () => {
  test('offers a new contract only for an ended plan with a contract', () => {
    const plans = [plan('1'), plan('2', { contract: null }), plan('3')];
    const actions = new Map<string, EquipmentReplacementPlanAction>([
      ['1', 'end'],
      ['2', 'end'],
      ['3', 'carry'],
    ]);
    expect(
      replacementRenewals(plans, (item) => actions.get(item.id) ?? 'carry').map((renewal) => renewal.plan.id),
    ).toEqual(['1']);
  });

  test('pre-fills the new contract from the old one, with an empty number in the previous system', () => {
    expect(renewedContractFields(contract)).toEqual({
      clientId: 'client-1',
      siteId: '',
      description: 'Jährliche Kesselwartung',
      operationalNote: 'Schlüssel beim Hausmeister',
    });
  });
});

describe('the successor plan schedule', () => {
  const published = new Set(['template-version-1']);
  test.each([
    // [next due date, today, effective from, first due]
    ['2027-01-31', '2026-12-03', '2026-12-03', '2027-01-31'], // month end ahead
    ['2028-02-29', '2026-12-03', '2026-12-03', '2028-02-29'], // leap day ahead
    ['2026-11-30', '2026-12-03', '2026-11-30', '2026-11-30'], // overdue month end stays overdue
    ['2024-02-29', '2026-12-03', '2024-02-29', '2024-02-29'], // overdue leap day
    ['2026-12-03', '2026-12-03', '2026-12-03', '2026-12-03'], // due today
  ])('next due %s on %s starts the plan on %s, first due %s', (nextDue, today, effective, firstDue) => {
    expect(renewedPlanSchedule(plan('1', { nextDueDate: nextDue }), published, today)).toEqual({
      templateVersionId: 'template-version-1',
      effectiveFromDate: effective,
      firstDueDate: firstDue,
    });
  });

  test('leaves the first due date to the office when the ended plan had none open', () => {
    expect(renewedPlanSchedule(plan('1', { nextDueDate: null }), published, '2026-12-03')).toEqual({
      templateVersionId: 'template-version-1',
      effectiveFromDate: '2026-12-03',
      firstDueDate: '',
    });
  });

  test('leaves the template empty when its version is no longer published', () => {
    expect(renewedPlanSchedule(plan('1'), new Set(), '2026-12-03').templateVersionId).toBe('');
  });
});

describe('an edited contract scope', () => {
  const successor = { client_id: 'client-1', site_id: 'site-1' };
  test.each([
    ['client-1', null, 'coverage-1'],
    ['client-1', 'site-1', 'coverage-1'],
    ['client-1', 'site-2', ''],
    ['client-2', null, ''],
  ])('customer %s, site %s selects %s', (clientId, siteId, coverageId) => {
    const result = renewedContractSelection({ id: 'coverage-1', clientId, siteId }, successor);
    expect(result.coverageId).toBe(coverageId);
    expect(Boolean(result.notice)).toBe(coverageId === '');
  });
});
