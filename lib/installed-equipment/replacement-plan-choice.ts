import type { EquipmentReplacementPlan, EquipmentReplacementPlanAction } from './types';

/**
 * A replaced device gets a new contract, so its plans end with it by default.
 * A plan that also covers other Anlagen moves to the successor instead:
 * ending it would end their maintenance too.
 */
export function defaultPlanAction(
  plan: Pick<EquipmentReplacementPlan, 'coversOtherEquipment'>,
): EquipmentReplacementPlanAction {
  return plan.coversOtherEquipment ? 'carry' : 'end';
}
