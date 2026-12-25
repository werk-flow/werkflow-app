import { expect, test } from 'bun:test';
import { driverErrors } from '../e2e/devices';

test('a driver that ended by itself is named, and a run without one names nothing', () => {
  const log = [
    '    t =    63.49s Getting device orientation',
    '<unknown>:0: error: -[driver.driver testHttpServer] : Failed to get screenshot: Timed out while requesting screenshot.',
    '    t =   140.49s Tear Down',
  ].join('\n');
  expect(driverErrors([log])).toEqual(['Failed to get screenshot: Timed out while requesting screenshot.']);
  expect(driverErrors(['    t =    63.49s Tapping 201.0, 448.0'])).toEqual([]);
});
