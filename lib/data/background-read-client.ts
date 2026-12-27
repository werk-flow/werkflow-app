import { z } from '@/lib/zod';

import type { BackgroundReadInput, BackgroundReadKind, BackgroundReadResult } from './background-reads';
import type { ActionFailure } from '@/lib/action-result';
import { readCauseHeaders } from '@/lib/realtime/read-cause';
import { repeatBrokenRead } from './repeat-broken-read';

export type BackgroundReadFailure = ActionFailure<'background_read_failed'>;

const envelopeSchema = z.object({ success: z.boolean() }).passthrough();

/**
 * Runs a registered background reader over `GET /api/background-read`, so the
 * fetch starts immediately instead of waiting in the browser's serialized
 * Server Action queue. The reader's own result type comes back unchanged; the
 * client checks the envelope and the HTTP status, and the route has already
 * verified the caller and the organization. Forward the live view's abort
 * signal so an obsolete read is cancelled instead of committing late.
 */
export async function readInBackground<Kind extends BackgroundReadKind>(
  kind: Kind,
  input: BackgroundReadInput<Kind>,
  signal?: AbortSignal,
): Promise<BackgroundReadResult<Kind> | BackgroundReadFailure> {
  try {
    const query = new URLSearchParams({ kind, input: JSON.stringify(input) });
    const response = await repeatBrokenRead(
      () =>
        fetch(`/api/background-read?${query}`, {
          cache: 'no-store',
          credentials: 'same-origin',
          headers: readCauseHeaders(signal),
          signal: signal ?? null,
        }),
      signal,
    );
    const parsed = envelopeSchema.safeParse(await response.json());
    if (!parsed.success || (!response.ok && parsed.data.success)) {
      return { success: false, error: 'background_read_failed' };
    }
    // Permanent: a reader's result has a compile-time type only. Checking it here needs a schema
    // per kind in the browser bundle, which can drift from its reader and refuse a result that
    // this same-origin read accepts today.
    return parsed.data as BackgroundReadResult<Kind>;
  } catch {
    return { success: false, error: 'background_read_failed' };
  }
}
