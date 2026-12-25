// The actual submission of a Zeitkorrektur over the in-memory database
// (werk-flow/werkflow-planning#1210): approved time whose job was deleted keeps
// naming that job and stays correctable, on it or moved to another job. The
// action refuses any other missing job and any job of another organization that
// a submission sends. The database refuses a foreign job that only the corrected
// time brings in (`hold_time_correction_jobs`, job_delete_recorded_time.sql).
import assert from 'node:assert/strict';
import { setSystemTime } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';

setSystemTime(new Date('2026-11-06T16:00:00.000Z'));

const id = (suffix: number) => `12100000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
const recordId = id(1);
const [ownJob, foreignJob, deletedJob, otherDeletedJob] = [id(11), id(12), id(13), id(14)];
const [onDeletedJob, onForeignJob] = [id(21), id(22)];

/** Approved added time of one day, 07:00 to 10:00 UTC, on the job. */
const application = (applicationId: string, day: string, jobId: string) => ({
  id: applicationId,
  organization_id: ORGANIZATION_A,
  request_id: applicationId,
  revision: 1,
  applied_at: '2026-11-05T08:00:00.000Z',
  applied_by: CALLER_ID,
  source_fingerprint: applicationId,
  applied_snapshot: {
    schemaVersion: 1,
    facts: (['clock_in', 'clock_out'] as const).map((entryType) => ({
      factId: entryType,
      employeeRecordId: recordId,
      userId: CALLER_ID,
      entryType,
      timestamp: `${day}T${entryType === 'clock_in' ? '07' : '10'}:00:00.000Z`,
      jobId,
      activityKind: 'work',
      isManual: true,
    })),
  },
});
const applications = [
  application(onDeletedJob, '2026-11-02', deletedJob),
  application(onForeignJob, '2026-11-03', foreignJob),
];

const world = installActionWorld({
  organization_members: [{ organization_id: ORGANIZATION_A, user_id: CALLER_ID, role: 'employee' }],
  employee_records: [{ id: recordId, organization_id: ORGANIZATION_A, user_id: CALLER_ID }],
  jobs: [
    { id: ownJob, organization_id: ORGANIZATION_A },
    { id: foreignJob, organization_id: ORGANIZATION_B },
  ],
  time_correction_applications: applications,
  time_correction_requests: applications.map((row) => ({
    id: row.request_id,
    organization_id: ORGANIZATION_A,
    subject_employee_record_id: recordId,
  })),
});
let filed: unknown[] = [];
world.rpc = ({ name, args }) => {
  if (name === 'read_time_correction_applications') return { data: applications, error: null };
  assert.equal(name, 'create_time_correction_request');
  filed.push(args.p_proposed_snapshot);
  return { data: { requestId: id(900), status: 'submitted', replayed: false }, error: null };
};
signInAs(world, 'employee');
const { submitTimeCorrection } = await import('@/lib/time-corrections/actions');

let operations = 0;
/** Files a change of the day's clock-in and answers the refusal, or the start and jobs it filed. */
async function correct(kind: 'edit' | 'reallocate', applicationId: string, jobId: string) {
  filed = [];
  const day = applicationId === onDeletedJob ? '2026-11-02' : '2026-11-03';
  const result = await submitTimeCorrection({
    organizationId: ORGANIZATION_A,
    subjectEmployeeRecordId: recordId,
    kind,
    reason: 'Zeit korrigieren',
    source: { kind: 'correction_application', id: applicationId, factId: 'clock_in' },
    proposedFacts: [
      {
        factId: 'changed',
        employeeRecordId: recordId,
        entryType: 'clock_in',
        timestamp: `${day}T${kind === 'edit' ? '07:15' : '07:00'}:00.000Z`,
        jobId,
        activityKind: 'work',
      },
    ],
    operationId: id(1000 + (operations += 1)),
  });
  if (!result.success) return { error: result.error, filed: filed.length };
  const facts: unknown = Reflect.get(Object(filed[0]), 'facts');
  assert.ok(Array.isArray(facts));
  return facts.map((fact) => [Reflect.get(Object(fact), 'timestamp'), Reflect.get(Object(fact), 'jobId')]);
}
const refused = { error: 'source_not_found', filed: 0 };

assert.deepEqual(
  await correct('edit', onDeletedJob, deletedJob),
  [
    ['2026-11-02T07:15:00.000Z', deletedJob],
    ['2026-11-02T10:00:00.000Z', deletedJob],
  ],
  'time of a deleted job moves its start and keeps the job it names',
);
assert.deepEqual(
  await correct('reallocate', onDeletedJob, ownJob),
  [
    ['2026-11-02T07:00:00.000Z', ownJob],
    ['2026-11-02T10:00:00.000Z', ownJob],
  ],
  'time of a deleted job moves to another job',
);
assert.deepEqual(
  await correct('reallocate', onDeletedJob, otherDeletedJob),
  refused,
  'a missing job the time does not name',
);
assert.deepEqual(
  await correct('reallocate', onDeletedJob, foreignJob),
  refused,
  "another organization's job",
);
assert.deepEqual(
  await correct('edit', onForeignJob, foreignJob),
  refused,
  "another organization's job, sent for time that already names it",
);
