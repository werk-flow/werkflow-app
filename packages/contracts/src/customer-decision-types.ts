// The customer's decision types and the reason rule, without a schema, so a
// browser module that only needs them (the decision dialog) loads no zod.
// `customer-decision.ts` builds the schemas from them.

/** The customer's answer to a customer-facing revision. */
export const CUSTOMER_DECISION_TYPES = [
  'customer_acknowledged',
  'customer_reserved',
  'customer_refused',
] as const;

type CustomerDecisionType = (typeof CUSTOMER_DECISION_TYPES)[number];

/** A refusal or a reservation states the customer's reason. */
export function customerDecisionNeedsReason(decision: CustomerDecisionType): boolean {
  return decision !== 'customer_acknowledged';
}
