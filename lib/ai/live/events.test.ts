import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { toJSONSchema } from 'zod';
import { KI_LIVE_PROTOCOL, kiLiveEventSchema } from '@/lib/ai/live/events';

// A tab whose build parses an older shape drops the new fields without a word; only a new protocol
// version makes it reload. So the shapes and the version change together.
test('the live protocol version moves with the shapes of its events', () => {
  const shapes = JSON.stringify(toJSONSchema(kiLiveEventSchema, { io: 'input', unrepresentable: 'any' }));
  const fingerprint = createHash('sha256').update(shapes).digest('hex').slice(0, 16);
  expect(
    { version: KI_LIVE_PROTOCOL, fingerprint },
    'An event shape changed: raise KI_LIVE_PROTOCOL in lib/ai/live/events.ts, then pin both here.',
  ).toEqual({ version: 6, fingerprint: '310d362f9617a819' });
});
