import { holdWrite } from './held-write-boundary';
export async function saveAccounting(input: { version: number }) {
  const refusal = await holdWrite('mapping', input);
  return refusal ? { success: false, error: refusal } : { success: true, version: input.version + 1 };
}
