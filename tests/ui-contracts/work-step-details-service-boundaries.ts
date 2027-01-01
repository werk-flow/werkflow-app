import { holdWrite } from './held-write-boundary';

/** The step dialog's save: held until the spec refuses it. */
export async function updateInstructionItemDetails(input: unknown) {
  const error = await holdWrite('updateInstructionItemDetails', input);
  if (error === null) throw new Error('The step details contract accepts no save.');
  return { success: false, error };
}
