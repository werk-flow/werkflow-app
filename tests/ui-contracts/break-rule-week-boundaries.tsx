import { memberIdentity } from '@/components/mitarbeiter/mitarbeiter-detail-header';
import { EMPLOYEE_BACK } from '@/components/mitarbeiter/mitarbeiter-detail-labels';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { useMemo, useState } from 'react';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
// The week views under a break rule that changed midweek: the Zeiterfassung
// week chart and the Mitarbeiter detail read the week on the client and must
// resolve each day against the rule version that applied to it.
import { WeekChart } from '@/components/shared/week-chart';
import { HoursDisplay } from '@/components/mitarbeiter/hours-display';
import { MitarbeiterDetailTimeCards } from '@/components/mitarbeiter/mitarbeiter-detail-time-cards';
import { useMitarbeiterDetailLiveTime } from '@/components/mitarbeiter/use-mitarbeiter-detail-live-time';
import { useMemberStatus } from '@/hooks/use-member-status';
import { useWeeklyTimeData } from '@/hooks/use-weekly-time-data';
import { EMPTY_HOLIDAY_CALENDAR, resolveDailyTargets, type DailyTarget } from '@/lib/personnel/targets';
import { addLocalDays } from '@werkflow/domain/berlin';
import type { BreakPolicy } from '@/lib/time-tracking/settings';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { answerReads } from './background-read-boundaries';

const ORGANIZATION_ID = '10000000-0000-4000-8000-000000000161';
const USER_ID = '20000000-0000-4000-8000-000000000161';

/** Manual breaks until Tuesday 08:00 Berlin, then 30 minutes from six hours on. */
const RULE_CHANGED_ON_TUESDAY: BreakPolicy = {
  breakMode: 'automatic',
  autoBreakThresholdMinutes: 360,
  autoBreakDurationMinutes: 30,
  secondStep: null,
  standbyRules: [],
  breakPolicyHistory: [
    {
      breakMode: 'manual',
      autoBreakThresholdMinutes: 360,
      autoBreakDurationMinutes: 30,
      secondStep: null,
      effectiveFrom: '2026-01-01T00:00:00.000Z',
    },
    {
      breakMode: 'automatic',
      autoBreakThresholdMinutes: 360,
      autoBreakDurationMinutes: 30,
      secondStep: null,
      effectiveFrom: '2026-09-08T06:00:00.000Z',
    },
  ],
};

function entry(id: string, entryType: TimeEntry['entryType'], timestamp: string): TimeEntry {
  return {
    id,
    userId: USER_ID,
    organizationId: ORGANIZATION_ID,
    entryType,
    timestamp,
    isManual: false,
    jobId: null,
    status: 'approved',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/**
 * Ten hours on Monday, 7 September 2026, and on Tuesday, both 07:00 to 17:00 Berlin, and
 * Wednesday's shift, running without a break since 04:00 Berlin.
 */
const WEEK_ENTRIES: TimeEntry[] = [
  entry('30000000-0000-4000-8000-000000000001', 'clock_in', '2026-09-07T05:00:00.000Z'),
  entry('30000000-0000-4000-8000-000000000002', 'clock_out', '2026-09-07T15:00:00.000Z'),
  entry('30000000-0000-4000-8000-000000000003', 'clock_in', '2026-09-08T05:00:00.000Z'),
  entry('30000000-0000-4000-8000-000000000004', 'clock_out', '2026-09-08T15:00:00.000Z'),
  entry('30000000-0000-4000-8000-000000000005', 'clock_in', '2026-09-09T02:00:00.000Z'),
];

/** An approved correction that ends Wednesday's shift at 10:00 Berlin, after six hours. */
const WEDNESDAY_CORRECTED_END = entry(
  '30000000-0000-4000-8000-000000000006',
  'clock_out',
  '2026-09-09T08:00:00.000Z',
);

/** The `time-entries` read: the recorded entries inside the requested range, corrected once the contract says so. */
function readBreakRuleWeekEntries(input: unknown): { success: true; entries: TimeEntry[] } {
  const range = input && typeof input === 'object' && 'from' in input && 'to' in input ? input : null;
  const from = range ? new Date(String(range.from)).getTime() : Number.NEGATIVE_INFINITY;
  const to = range ? new Date(String(range.to)).getTime() : Number.POSITIVE_INFINITY;
  return {
    success: true,
    entries: [
      ...WEEK_ENTRIES,
      ...(window.breakRuleWeekContract.correctionApproved ? [WEDNESDAY_CORRECTED_END] : []),
    ].filter((row) => {
      const at = new Date(row.timestamp).getTime();
      return at >= from && at <= to;
    }),
  };
}

/**
 * The `weekly-targets` read: the week of Monday, 7 September 2026, as the
 * resolver gives it to a person without Wochenplan or conditions, eight hours
 * Monday to Friday. The real page always reads these targets; a week without
 * them owes no overtime, so the overtime split here needs them.
 */
export function readBreakRuleWeekTargets(): { success: true; targets: DailyTarget[] } {
  const dates = Array.from({ length: 7 }, (_, index) => addLocalDays('2026-09-07', index));
  return {
    success: true,
    targets: resolveDailyTargets(dates, {
      schedules: [],
      conditions: [],
      calendar: EMPTY_HOLIDAY_CALENDAR,
      employment: { entryDate: null, exitDate: null, earlier: [] },
    }),
  };
}

function targetsForHours(hours: number): DailyTarget[] {
  return readBreakRuleWeekTargets().targets.map((target) =>
    target.targetMinutes > 0
      ? { ...target, targetMinutes: hours * 60, baseTargetMinutes: hours * 60 }
      : target,
  );
}

/**
 * The `weekly-targets` read as the week views perform it: it answers the contract's daily hours as
 * they were when it started, or fails when they were `null`, after `targetsHeld` if that was set.
 */
async function readBreakRuleWeekTargetsLive(): Promise<
  { success: true; targets: DailyTarget[] } | { success: false; error: string }
> {
  const { targetHours: hours, targetsHeld } = window.breakRuleWeekContract;
  await targetsHeld;
  if (hours === null) return { success: false, error: 'load_failed' };
  return { success: true, targets: targetsForHours(hours) };
}

/** Manual breaks, saved before the history existed: no recorded versions. */
const MANUAL_WITHOUT_VERSIONS: BreakPolicy = {
  breakMode: 'manual',
  autoBreakThresholdMinutes: 360,
  autoBreakDurationMinutes: 30,
  secondStep: null,
  breakPolicyHistory: [],
  standbyRules: [],
};

/**
 * The page's server data after another session switched the automatic break
 * on, Tuesday 06:00 Berlin: the first save recorded the manual rule first.
 */
const SAVED_ON_TUESDAY: BreakPolicy = {
  breakMode: 'automatic',
  autoBreakThresholdMinutes: 360,
  autoBreakDurationMinutes: 30,
  secondStep: null,
  standbyRules: [],
  breakPolicyHistory: [
    {
      breakMode: 'manual',
      autoBreakThresholdMinutes: 360,
      autoBreakDurationMinutes: 30,
      secondStep: null,
      effectiveFrom: '1970-01-01T00:00:00.000Z',
    },
    {
      breakMode: 'automatic',
      autoBreakThresholdMinutes: 360,
      autoBreakDurationMinutes: 30,
      secondStep: null,
      effectiveFrom: '2026-09-08T04:00:00.000Z',
    },
  ],
};

declare global {
  interface Window {
    /**
     * What the `break-policy` read answers: the saved rule, or `null` for a failed read; whether
     * the office approved the correction that ends Wednesday's shift; and what the `weekly-targets`
     * read answers (`readBreakRuleWeekTargetsLive`).
     */
    breakRuleWeekContract: {
      policy: BreakPolicy | null;
      policyReads: number;
      correctionApproved: boolean;
      targetHours: number | null;
      targetsHeld: Promise<void> | null;
    };
  }
}
window.breakRuleWeekContract = {
  policy: MANUAL_WITHOUT_VERSIONS,
  policyReads: 0,
  correctionApproved: false,
  targetHours: 8,
  targetsHeld: null,
};

/** The `break-policy` read: the rule the contract set, or a failure. */
function readBreakRuleWeekPolicy():
  | { success: true; breakPolicy: BreakPolicy }
  | { success: false; error: string } {
  window.breakRuleWeekContract.policyReads += 1;
  const { policy } = window.breakRuleWeekContract;
  return policy ? { success: true, breakPolicy: policy } : { success: false, error: 'load_failed' };
}

function ZeiterfassungWeek({ breakPolicy, label }: { breakPolicy: BreakPolicy; label: string }) {
  const { weekData, todayIndex, weekLabel, weekTargets } = useWeeklyTimeData({
    organizationId: ORGANIZATION_ID,
    userId: USER_ID,
    breakPolicy,
  });
  return (
    <section aria-label={label}>
      <WeekChart
        weekData={weekData}
        todayIndex={todayIndex}
        weekLabel={weekLabel}
        weekTargets={weekTargets}
      />
    </section>
  );
}

function MitarbeiterDetailWeek() {
  const liveTime = useMitarbeiterDetailLiveTime({
    organizationId: ORGANIZATION_ID,
    userId: USER_ID,
    breakPolicy: RULE_CHANGED_ON_TUESDAY,
    initialWeek: null,
  });
  return (
    <>
      <section aria-label="Mitarbeiter">
        <RecordPageFrame
          variant="standard"
          back={EMPLOYEE_BACK}
          number="Jana Weber"
          state={{
            kind: 'ready',
            title: 'Jana Weber',
            ...memberIdentity(
              {
                firstName: 'Jana',
                lastName: 'Weber',
                userId: USER_ID,
                email: 'jana@example.test',
                role: 'employee',
                joinedAt: '2026-01-01',
              },
              null,
            ),
            next: { region: <MitarbeiterDetailTimeCards liveTime={liveTime} /> },
            facts: [{ id: 'profile', title: 'Profil', state: { kind: 'ready', content: 'Jana Weber' } }],
            side: {
              afterMain: [{ id: 'teams', title: 'Teams', state: { kind: 'ready', content: 'Montage' } }],
              afterFacts: [{ id: 'files', title: 'Dokumente', state: { kind: 'ready', content: 'Plan' } }],
            },
          }}
        />
      </section>
    </>
  );
}

/** The member's row on the Mitarbeiter list: today's progress against Wednesday's target. */
function MitarbeiterListRow() {
  const memberIds = useMemo(() => [USER_ID], []);
  const { statusMap } = useMemberStatus({
    organizationId: ORGANIZATION_ID,
    memberIds,
    breakPolicy: RULE_CHANGED_ON_TUESDAY,
  });
  return (
    <section aria-label="Mitarbeiter-Liste">
      <HoursDisplay status={statusMap[USER_ID]} target={readBreakRuleWeekTargets().targets[2]} />
    </section>
  );
}

/** The page stays mounted across scope changes and reads saved break rules itself. */
function ZeiterfassungWeekLive() {
  const [scope, setScope] = useState<'original' | 'organization' | 'person'>('original');
  const { weekData, todayIndex, weekLabel, weekTargets, isStale, targetsStale, refetch } = useWeeklyTimeData({
    organizationId: scope === 'organization' ? '10000000-0000-4000-8000-000000000162' : ORGANIZATION_ID,
    userId: scope === 'person' ? '20000000-0000-4000-8000-000000000162' : USER_ID,
    initialWeekTargets: scope === 'organization' ? targetsForHours(6) : undefined,
    breakPolicy: MANUAL_WITHOUT_VERSIONS,
  });
  return (
    <section aria-label="Zeiterfassung live">
      <output aria-label="Wochenstand">{isStale ? 'veraltet' : 'aktuell'}</output>
      <output aria-label="Sollstand">{targetsStale ? 'letzter Stand' : 'aktuell'}</output>
      <button type="button" onClick={() => void refetch()}>
        Woche neu laden
      </button>
      <button type="button" onClick={() => setScope('organization')}>
        Organisation wechseln
      </button>
      <button type="button" onClick={() => setScope('person')}>
        Andere Person
      </button>
      <WeekChart
        weekData={weekData}
        todayIndex={todayIndex}
        weekLabel={weekLabel}
        weekTargets={weekTargets}
      />
    </section>
  );
}

/** The week of a page that stays open while another session saves the rule. */
function ZeiterfassungWeekAcrossASave() {
  const [breakPolicy, setBreakPolicy] = useState(MANUAL_WITHOUT_VERSIONS);
  return (
    <>
      <ZeiterfassungWeek breakPolicy={breakPolicy} label="Zeiterfassung offen" />
      <button
        type="button"
        onClick={() => {
          // The server render and the week's own read both answer the saved rule.
          window.breakRuleWeekContract.policy = SAVED_ON_TUESDAY;
          setBreakPolicy(SAVED_ON_TUESDAY);
        }}
      >
        Neue Regel übernehmen
      </button>
    </>
  );
}

export function BreakRuleWeekFixture() {
  return (
    <RealtimeProvider>
      <ZeiterfassungWeek breakPolicy={RULE_CHANGED_ON_TUESDAY} label="Zeiterfassung" />
      <MitarbeiterDetailWeek />
      <MitarbeiterListRow />
      <ZeiterfassungWeekAcrossASave />
      <ZeiterfassungWeekLive />
    </RealtimeProvider>
  );
}

answerReads({
  'time-entries': (input) => readBreakRuleWeekEntries(input),
  'break-policy': () => readBreakRuleWeekPolicy(),
  // The week views read their targets: without them a week owes no overtime.
  'weekly-targets': () => readBreakRuleWeekTargetsLive(),
});
