import type { ActionResult } from '@/lib/action-result';
import type { RecordChargingBasisInput } from '@/lib/orders/charging-basis';
import { holdWrite } from './held-write-boundary';

// The Abrechnungsgrundlage dialog's save waits at the write gate; the spec
// accepts it or refuses it with a code.
export async function recordWorkChargingBasis(
  input: RecordChargingBasisInput,
): Promise<ActionResult<{ basisId: string; version: number; workId: string; updatedAt: string }>> {
  const refusal = await holdWrite('recordWorkChargingBasis', input);
  if (refusal !== null) return { success: false, error: refusal };
  return {
    success: true,
    basisId: 'contract-basis-recorded',
    version: input.expectedVersion + 1,
    workId: input.target.targetId,
    updatedAt: '2026-12-03T08:00:00.000000+00:00',
  };
}
