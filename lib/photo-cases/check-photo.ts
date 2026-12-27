import 'server-only';

import { boundedWrite } from '@/lib/ai/bounded-write';
import { AI_MODEL_PRICE, costMicroUsd } from '@/lib/ai/cost';
import { runExtraction } from '@/lib/ai/extract/call';
import {
  cappedCustomerPhoto,
  customerPhotoExtraction,
  type CustomerPhotoReading,
} from '@/lib/ai/extract/customer-photo';
import { AI_PHOTO_CHECK_LIMITS, maxExtractionCostMicroUsd } from '@/lib/ai/limits';
import { resolveAiModel } from '@/lib/ai/model';
import type { AiModelCallRecord } from '@/lib/ai/tools/define-tool';
import { logError } from '@/lib/logging';
import { consumeRateLimit } from '@/lib/security/rate-limit';
import { readStorageObject } from '@/lib/storage/r2';
import type { AdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { openedLink, type CustomerLink } from './customer-route';
import type { PhotoVerdict } from './photo-check';

// The one check of a stored photo: reserved in the ledger, read by the quarantined extractor, ledgered, kept on the
// photo's row. Whatever fails, the photo is stored already, and a photo without a result says that its check is missing.

type StartedCheck = { id: string; runId: string; slot: string; path: string };

/** Ledgers the check's one model call; false when the ledger could not take it. */
const recorderOf =
  (admin: AdminClient, organizationId: string, runId: string, modelId: string): AiModelCallRecord =>
  (usage, outcome, promptVersion) =>
    boundedWrite('photoCheck: attempt record failed', AI_PHOTO_CHECK_LIMITS.ledgerTimeoutMs, 2, (signal) =>
      admin
        .rpc('record_ai_run_attempt', {
          p_organization_id: organizationId,
          p_run_id: runId,
          p_idempotency_key: `${runId}:photo`,
          p_model_id: modelId,
          p_prompt_version: promptVersion,
          p_input_tokens: usage.inputTokens,
          p_output_tokens: usage.outputTokens,
          p_cache_read_tokens: usage.cacheReadTokens,
          p_cache_write_tokens: usage.cacheWriteTokens,
          p_cost_micro_usd: costMicroUsd(usage, AI_MODEL_PRICE),
          p_outcome: outcome,
        })
        .abortSignal(signal),
    );

/**
 * Whether the photo may still go to the provider: its link opens the case, and the case still holds the photo. A
 * question the database did not answer throws, so no call is made and the log says why.
 */
async function maySend(admin: AdminClient, { hash, organizationId, caseId }: CustomerLink, id: string) {
  const [opened, { data, error }] = await Promise.all([
    openedLink(admin, hash),
    admin
      .from('photo_case_files')
      .select('id')
      .eq('organization_id', organizationId)
      .eq('case_id', caseId)
      .eq('id', id)
      .maybeSingle(),
  ]);
  if (error) throw error;
  if ('error' in opened) throw opened.error;
  return data !== null && opened.link !== null;
}

/** Reads the stored photo within the check's time. Null when nothing came of it. */
async function readPhoto(
  admin: AdminClient,
  link: CustomerLink,
  { id, slot, path }: StartedCheck,
  record: AiModelCallRecord,
): Promise<CustomerPhotoReading | null> {
  const spec = customerPhotoExtraction(slot);
  if (!spec) return null;
  const signal = AbortSignal.timeout(AI_PHOTO_CHECK_LIMITS.totalTimeoutMs);
  try {
    const bytes = await readStorageObject({ organizationId: link.organizationId, path, abortSignal: signal });
    const result = await runExtraction(
      spec,
      { bytes, mimeType: 'image/jpeg' },
      {
        signal,
        progress: () => undefined,
        // The token count sends the photo too, so both ask first.
        admit: () => maySend(admin, link, id),
        // Time that ran out during the question makes no call either, so nothing is charged.
        modelCall: async (call) =>
          (await maySend(admin, link, id)) && !signal.aborted ? call(record) : 'stopped',
      },
    );
    return result.status === 'read' ? cappedCustomerPhoto(slot, result.answer) : null;
  } catch (error) {
    logError('photoCheck: photo read failed', error);
    return null;
  }
}

/** Runs the reserved check. A call the ledger could not take keeps the run's hold as its charge. */
async function runPhotoCheck(
  admin: AdminClient,
  link: CustomerLink,
  check: StartedCheck,
): Promise<CustomerPhotoReading | null> {
  const model = resolveAiModel();
  let ledgered = true;
  const record = recorderOf(
    admin,
    link.organizationId,
    check.runId,
    model === 'unavailable' ? model : model.modelId,
  );
  const reading = await readPhoto(admin, link, check, async (...call) => {
    // Made, and unrecorded until the ledger says otherwise, also when the write throws.
    ledgered = false;
    ledgered = await record(...call);
    return ledgered;
  });
  if (ledgered)
    await boundedWrite('photoCheck: settlement failed', AI_PHOTO_CHECK_LIMITS.ledgerTimeoutMs, 2, (signal) =>
      admin
        .rpc('settle_ai_run', {
          p_organization_id: link.organizationId,
          p_run_id: check.runId,
          p_status: reading ? 'succeeded' : 'failed',
        })
        .abortSignal(signal),
    );
  return reading;
}

/**
 * Checks one stored photo of the link's case, once. The verdict names a flaw only when the customer is to be asked for
 * a better photo, which happens once for each motif; it is null when the check is missing.
 */
export async function checkPhoto(
  admin: AdminClient,
  link: CustomerLink,
  id: string,
): Promise<{ verdict: PhotoVerdict } | { error: { message: string } }> {
  const { hash, organizationId } = link;
  const limited = await consumeRateLimit({
    action: 'photo_check_per_organization',
    subject: organizationId,
  });
  if (limited !== 'allowed') return { verdict: null };
  const { data, error } = await admin
    .rpc('start_photo_check', {
      p_organization_id: organizationId,
      p_link_hash: hash,
      p_file_id: id,
      p_reserve_micro_usd: maxExtractionCostMicroUsd(AI_PHOTO_CHECK_LIMITS),
    })
    .single();
  if (error) return { error };
  if (data.verdict !== 'reserved') return { verdict: null };
  const reading = await runPhotoCheck(admin, link, {
    id,
    runId: data.run_id,
    slot: data.slot,
    path: data.storage_path,
  });
  if (!reading) return { verdict: null };
  const { readability } = reading;
  const saved = await admin.rpc(
    'save_photo_check',
    rpcArgs('save_photo_check', {
      p_organization_id: organizationId,
      p_link_hash: hash,
      p_file_id: id,
      p_readability: readability,
      p_manufacturer: reading.manufacturer,
      p_model: reading.model,
      p_built_year: reading.builtYear,
      p_error_code: reading.errorCode,
    }),
  );
  if (saved.error) return { error: saved.error };
  // Null for a photo that is gone, and for a flaw nobody is asked about again.
  return { verdict: saved.data === readability ? readability : null };
}
