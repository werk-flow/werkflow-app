// Isolated stand-in for `@/lib/org-export/actions`: the start and every part
// build wait in the write gate until the spec answers them. An answer brings
// the same exports along, or the spec renders its own read after it.
import type { ActionResult } from '@/lib/action-result';
import { holdWrite } from './held-write-boundary';

export const CONTRACT_PART_IDS = ['contract-part-data', 'contract-part-files'] as const;

export async function startOrganizationExport(): Promise<
  ActionResult<{ exportId: string; partIds: string[] }>
> {
  const refusal = await holdWrite('start-export', null);
  if (!refusal) window.uiContractExportAnswered?.();
  return refusal
    ? { success: false, error: refusal }
    : { success: true, exportId: 'contract-export', partIds: [...CONTRACT_PART_IDS] };
}

export async function buildOrganizationExportPart(partId: unknown): Promise<ActionResult> {
  const refusal = await holdWrite('build-part', partId);
  window.uiContractExportAnswered?.();
  return refusal ? { success: false, error: refusal } : { success: true };
}

export async function downloadOrganizationExportPart(): Promise<ActionResult<{ url: string }>> {
  return { success: false, error: 'export_download_failed' };
}
