// Entered work that a break end starts for its job (werk-flow/werkflow-planning#1192): the job's time
// card and billing proposal count it once, as the week and the Zeitkonto do, whether or not a clock-in
// names the job too, with and without an approved correction on the day.
import assert from 'node:assert/strict';
import { ORGANIZATION_A } from './action-boundary-world';
import { correct, enter } from './entered-day-world';
import {
  boundary,
  goTo,
  jobId as jobA,
  minutes,
  now,
  otherJobId as jobB,
  startCase,
} from './running-time-correction-world';

const { approvedTimeOfJob } = await import('@/lib/orders/billing-time');
const { createSupabaseAdminClient } = await import('@/lib/supabase/admin');
const { readCorrectedJobTime } = await import('@/lib/time-tracking/job-entry-read');
const { collectJobWorkSessions } = await import('@/lib/time-tracking/job-work-sessions');

/** Work minutes in the week and the Zeitkonto, and on both jobs by their time cards and billing proposals. */
async function counted() {
  const jobs = await readCorrectedJobTime(createSupabaseAdminClient(), {
    organizationId: ORGANIZATION_A,
    jobIds: [jobA, jobB],
    onlyUserId: null,
  });
  assert.ok(jobs);
  const { week, zeitkonto } = await minutes();
  return {
    totals: [week.work, zeitkonto.work],
    cards: jobs.map(({ jobId, entries }) =>
      collectJobWorkSessions(entries, jobId).reduce(
        (sum, session) => sum + (session.durationMinutes ?? 0),
        0,
      ),
    ),
    billed: jobs.map(({ jobId, entries }) =>
      approvedTimeOfJob(jobId, entries, new Date(now())).reduce(
        (sum, { thousandths }) => sum + thousandths * 0.06,
        0,
      ),
    ),
  };
}
const expected = (total: number, ofJobs: [number, number]) => ({
  totals: [total, total],
  cards: ofJobs,
  billed: ofJobs,
});

for (const [name, clockInAfter, ofJobs] of [
  ['the break end alone', null, [180, 210]],
  ['a clock-in of the same job at the break end', jobB, [180, 210]],
  ['a clock-in of the other job at the break end', jobA, [390, 0]],
] as const) {
  startCase();
  goTo('42:00');
  enter('clock_in', '07:00', jobA);
  enter('break_start', '10:00');
  enter('break_end', '10:30', jobB);
  if (clockInAfter) enter('clock_in', '10:30', clockInAfter);
  enter('clock_out', '14:00');
  assert.deepEqual(await counted(), expected(390, [...ofJobs]), name);

  await correct(null, {
    kind: 'add',
    proposedFacts: [
      boundary('clock_in', '15:00', { activityKind: 'work', jobId: jobA }),
      boundary('clock_out', '16:00', { activityKind: 'work', jobId: jobA }),
    ],
  });
  assert.deepEqual(await counted(), expected(450, [ofJobs[0] + 60, ofJobs[1]]), `${name}, corrected day`);
}
