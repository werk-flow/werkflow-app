// The spec can inspect each company profile write and answer it after an
// organization switch. It receives uploaded bytes at the ticket's address.
import type { ActionResult } from '@/lib/action-result';
import type { SaveCompanyProfileResult } from '@/lib/company-profile/profile';
import { holdWrite } from './held-write-boundary';

export async function saveCompanyDocumentProfile(input: unknown): Promise<SaveCompanyProfileResult> {
  const refusal = await holdWrite('save-company-profile', input);
  return refusal ? { success: false, error: refusal } : { success: true, version: 4 };
}

export async function removeCompanyDocumentFile(input: unknown): Promise<ActionResult> {
  const refusal = await holdWrite('remove-company-file', input);
  return refusal ? { success: false, error: refusal } : { success: true };
}

export async function createCompanyDocumentFileUploadTicket(input: unknown) {
  const refusal = await holdWrite('company-file-ticket', input);
  return refusal
    ? { success: false as const, error: refusal }
    : { success: true as const, ticket: { uploadUrl: 'http://localhost/upload', fileId: 'contract-file' } };
}

export async function finalizeCompanyDocumentFileUpload(input: unknown): Promise<ActionResult> {
  const refusal = await holdWrite('company-file-finalize', input);
  return refusal ? { success: false, error: refusal } : { success: true };
}
