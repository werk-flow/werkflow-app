import type {
  EquipmentReplacementContract,
  EquipmentReplacementPlan,
  EquipmentReplacementPlanAction,
  EquipmentRow,
} from './types';

/** An ended plan with its contract: the replacement offers a new contract, pre-filled from it. */
export type ReplacementRenewal = {
  plan: EquipmentReplacementPlan;
  contract: EquipmentReplacementContract;
};

/** The ended plans that had a contract, in the dialog's order. */
export function replacementRenewals(
  plans: readonly EquipmentReplacementPlan[],
  actionOf: (plan: EquipmentReplacementPlan) => EquipmentReplacementPlanAction,
): ReplacementRenewal[] {
  return plans.flatMap((plan) =>
    plan.contract && actionOf(plan) === 'end' ? [{ plan, contract: plan.contract }] : [],
  );
}

/** The new contract's fields, taken from the old one; its number in the previous system starts empty. */
export function renewedContractFields(contract: EquipmentReplacementContract): {
  clientId: string;
  siteId: string;
  description: string;
  operationalNote: string;
} {
  return {
    clientId: contract.clientId,
    siteId: contract.siteId ?? '',
    description: contract.description ?? '',
    operationalNote: contract.operationalNote ?? '',
  };
}

/**
 * The schedule of the successor's new plan, taken from the ended one: its
 * template while still published, and the ended plan's next due date as the
 * first one. The plan takes effect today, or on that date when it already
 * lies in the past, so an overdue obligation stays overdue on the new plan.
 * Without a next due date the office enters one.
 */
export function renewedPlanSchedule(
  plan: EquipmentReplacementPlan,
  publishedTemplateVersionIds: ReadonlySet<string>,
  today: string,
): { templateVersionId: string; effectiveFromDate: string; firstDueDate: string } {
  const firstDueDate = plan.nextDueDate ?? '';
  return {
    templateVersionId: publishedTemplateVersionIds.has(plan.terms.templateVersionId)
      ? plan.terms.templateVersionId
      : '',
    effectiveFromDate: firstDueDate && firstDueDate < today ? firstDueDate : today,
    firstDueDate,
  };
}

/** A changed contract scope cannot silently become an invalid plan selection. */
export function renewedContractSelection(
  coverage: Pick<EquipmentReplacementContract, 'id' | 'clientId' | 'siteId'>,
  successor: Pick<EquipmentRow, 'client_id' | 'site_id'>,
): { coverageId: string; notice: string | null } {
  const compatible =
    coverage.clientId === successor.client_id &&
    (coverage.siteId === null || coverage.siteId === successor.site_id);
  return compatible
    ? { coverageId: coverage.id, notice: null }
    : {
        coverageId: '',
        notice:
          'Der neue Vertrag gilt für einen anderen Kunden oder Einsatzort. Wähle einen passenden Vertrag für diese Anlage.',
      };
}
