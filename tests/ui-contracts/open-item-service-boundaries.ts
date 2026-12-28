import { holdWrite } from './held-write-boundary';

export async function recordOpenItemPayment(input: unknown) {
  const error = await holdWrite('payment', input);
  if (error === 'answer_lost') throw new Error('Response lost');
  return error ? { success: false, error } : { success: true };
}

export async function reverseInvoicePayment(input: unknown) {
  const error = await holdWrite('reverse', input);
  if (error === 'answer_lost') throw new Error('Response lost');
  return error ? { success: false, error } : { success: true };
}
