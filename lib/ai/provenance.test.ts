import { expect, test } from 'bun:test';

import { madeViaAi } from '@/lib/ai/provenance';

test('only a history entry with WerkFlow KI provenance reads as made via WerkFlow KI', () => {
  expect(madeViaAi({ via: { agent: 'werkflow_ki', threadId: 't', toolCallId: 'c', approvalId: 'a' } })).toBe(
    true,
  );
  expect(madeViaAi({ summary: 'Heizung fällt aus' })).toBe(false);
  expect(madeViaAi({ via: { agent: 'import' } })).toBe(false);
});
