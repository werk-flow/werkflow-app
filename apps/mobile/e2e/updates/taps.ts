import { deepStrictEqual, equal } from 'node:assert/strict';
import { timeActivitySelectionSchema } from '@werkflow/contracts/activity-selection-schema';
import {
  fieldSyncBatchSchema,
  fieldSyncEnvelopeSchema,
  TIME_TRANSITION_KIND,
} from '@werkflow/contracts/operations';
import { timeTransitionPayloadSchema } from '@werkflow/contracts/time-transition';
import { uuidSchema } from '@werkflow/contracts/uuid';
import { z } from '@werkflow/contracts/zod';

const tap = z.object({
  operationId: uuidSchema,
  capturedAt: z.iso.datetime(),
  action: z.string(),
  selection: timeActivitySelectionSchema,
});
type Tap = z.infer<typeof tap>;
const report = z.object({
  build: z.string(),
  bundle: z.enum(['embedded', 'ota-proof']),
  embedded: z.boolean(),
  emergency: z.literal(false),
  next: z.enum(['none', 'new', 'rollback']),
  taps: z.array(tap),
});

export function clockEvidence() {
  let original: Tap[] = [];
  const received: Tap[] = [];
  let online = false;
  return {
    observe(body: unknown) {
      const { build, bundle, embedded, next, taps } = report.parse(body);
      equal(embedded, bundle === 'embedded', 'The JavaScript marker disagrees with Expo.');
      const name = `proof-${build}-${bundle}-${next}-${taps.length}`;
      if (build === '1' && taps.length === 3 && !original.length) {
        deepStrictEqual(
          taps.map(({ action, selection }) => `${action} ${selection.kind}`),
          ['start travel', 'switch work', 'switch break'],
        );
        equal(new Set(taps.map(({ operationId }) => operationId)).size, 3);
        original = taps;
      }
      if (build === '2' && !online) {
        equal(original.length, 3);
        deepStrictEqual(taps, original, `${name} lost or changed unsent taps: ${JSON.stringify(original)}`);
      }
      return name;
    },
    reconnect() {
      online = true;
    },
    // Count each incoming operation, including a replay that the stand-in deduplicates.
    receive(body: unknown) {
      if (!online) return;
      for (const raw of fieldSyncBatchSchema.parse(body).operations) {
        const { operationId, capturedAt, kind, payload } = fieldSyncEnvelopeSchema.parse(raw);
        equal(kind, TIME_TRANSITION_KIND);
        const { action, selection } = timeTransitionPayloadSchema.parse(payload);
        received.push(tap.parse({ operationId, capturedAt, action, selection }));
      }
    },
    verify(recorded: number) {
      equal(online, true);
      equal(original.length, 3);
      deepStrictEqual(received, original, 'Expected exactly the original taps, once each in order.');
      equal(recorded, original.length, 'The stand-in did not record every tap.');
      return received;
    },
  };
}
