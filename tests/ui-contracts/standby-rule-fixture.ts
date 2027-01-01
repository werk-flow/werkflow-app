import type { StandbyRuleSettings } from '@/lib/time-tracking/standby-rule-read';

export const STANDBY_RULE_ORGANIZATION = '00000000-0000-4000-8000-0000000000a1';

/** A rule switched off from December, after the carried-over rule that counted standby. */
export const STANDBY_RULE: StandbyRuleSettings = {
  lines: [
    {
      id: 'switch',
      effectiveFrom: '2026-12-01',
      countsAsWorkingTime: false,
      previousCountsAsWorkingTime: true,
      carriedOver: false,
      recordedByName: 'Anna Admin',
      recordedAt: '2026-11-28T09:30:00.000Z',
    },
    {
      id: 'carried-over',
      effectiveFrom: '1970-01-01',
      countsAsWorkingTime: true,
      previousCountsAsWorkingTime: null,
      carriedOver: true,
      recordedByName: null,
      recordedAt: '2026-11-01T06:00:00.000Z',
    },
  ],
  ruleCount: 2,
  countsToday: false,
  zeitkontoFollowsRule: true,
  today: '2026-12-03',
};
