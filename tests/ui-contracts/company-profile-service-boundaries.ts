// The spec can inspect each company profile write and answer it after an organization switch.
import type { ActionResult } from '@/lib/action-result';
import type { SaveCompanyProfileResult } from '@/lib/company-profile/profile';
import { holdWrite, unexpectedWrite } from './held-write-boundary';

export async function saveCompanyDocumentProfile(input: unknown): Promise<SaveCompanyProfileResult> {
  const refusal = await holdWrite('save-company-profile', input);
  return refusal ? { success: false, error: refusal } : { success: true, version: 4 };
}

export async function removeCompanyDocumentFile(input: unknown): Promise<ActionResult> {
  const refusal = await holdWrite('remove-company-file', input);
  return refusal ? { success: false, error: refusal } : { success: true };
}

export const createCompanyDocumentFileUploadTicket = unexpectedWrite;
export const finalizeCompanyDocumentFileUpload = unexpectedWrite;
