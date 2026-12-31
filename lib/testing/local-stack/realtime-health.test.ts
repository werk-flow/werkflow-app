import { expect, test } from 'bun:test';
import { ensureRealtimeHealthy, type RealtimeProbeResult } from './realtime-health';

test('a second probe that fails or stays slow after the restart stops the timing groups', async () => {
  const slow: RealtimeProbeResult = { ok: true, elapsedMs: 9_000 };
  const readiness = (second: RealtimeProbeResult) => {
    const answers = [slow, second];
    return ensureRealtimeHealthy({
      probe: async () => answers.shift() ?? second,
      restart: () => undefined,
      maxElapsedMs: 5_000,
      log: () => undefined,
    });
  };
  await expect(readiness({ ok: false, elapsedMs: 30_000, detail: 'join TIMED_OUT' })).rejects.toThrow(
    'not healthy after a restart (join TIMED_OUT)',
  );
  await expect(readiness(slow)).rejects.toThrow('remains slow after a restart');
});
