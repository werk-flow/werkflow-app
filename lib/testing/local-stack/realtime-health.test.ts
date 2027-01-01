import { expect, test } from 'bun:test';
import { ensureRealtimeHealthy, type RealtimeProbeResult } from './realtime-health';

test('a second probe that fails or stays slow after the restart stops the timing groups', async () => {
  const slow: RealtimeProbeResult = { ok: true, elapsedMs: 9_000 };
  const failed: RealtimeProbeResult = { ok: false, elapsedMs: 30_000, detail: 'join TIMED_OUT' };
  const readiness = (first: RealtimeProbeResult, second: RealtimeProbeResult) => {
    const answers = [first, second];
    return ensureRealtimeHealthy({
      probe: async () => answers.shift() ?? second,
      restart: () => undefined,
      maxElapsedMs: 5_000,
      log: () => undefined,
    });
  };
  for (const first of [slow, failed])
    await expect(readiness(first, failed)).rejects.toThrow('not healthy after a restart (join TIMED_OUT)');
  await expect(readiness(slow, slow)).rejects.toThrow('remains slow after a restart');
});
