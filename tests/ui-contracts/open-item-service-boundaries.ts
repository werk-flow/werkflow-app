import { holdWrite } from './held-write-boundary';

export async function recordOpenItemPayment(input: unknown) {
  const error = await holdWrite('payment', input);
  return error ? { success: false, error } : { success: true };
}
