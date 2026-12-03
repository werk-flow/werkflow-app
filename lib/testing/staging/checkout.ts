/** Only these field names may leave Stripe's form. No label, message or typed value is printed. */
const CHECKOUT_FIELDS = [
  'cardNumber',
  'cardExpiry',
  'cardCvc',
  'iban',
  'name',
  'email',
  'addressLine1',
  'addressLine2',
  'postalCode',
  'city',
  'country',
] as const;

type CheckoutState = {
  checkout: boolean;
  enabled: boolean;
  busy: boolean;
  challenge: boolean;
  complete: boolean;
  invalid: readonly string[];
};

/** Projects the snapshot onto fixed names and booleans, even if a caller passes page text as a name. */
export function checkoutStateText(state: CheckoutState): string {
  const invalid = CHECKOUT_FIELDS.filter((field) => state.invalid.includes(field));
  return `checkout=${state.checkout} enabled=${state.enabled} busy=${state.busy} challenge=${state.challenge} complete=${state.complete} invalid=${invalid.join(',') || 'none'}`;
}
