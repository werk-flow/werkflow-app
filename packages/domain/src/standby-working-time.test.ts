import { describe, expect, test } from 'bun:test';

import { standbyIsWorkingTime } from './standby-working-time';

// The organization's standby rule (docs/features/time-tracking.md, „Standby rule“).

describe('whether a standby is working time', () => {
  test('on site (Bereitschaftsdienst) always is, whatever the rule says', () => {
    expect(standbyIsWorkingTime('on_site', false)).toBe(true);
    expect(standbyIsWorkingTime('on_site', true)).toBe(true);
  });

  test('away from the site, without a place or from a legacy entry, only where the rule counts it', () => {
    for (const context of ['remote', 'unspecified', undefined] as const) {
      expect(standbyIsWorkingTime(context, false)).toBe(false);
      expect(standbyIsWorkingTime(context, true)).toBe(true);
    }
  });
});
