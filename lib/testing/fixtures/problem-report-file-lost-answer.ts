// The actual finalize of a problem report's file over the in-memory database
// and an in-memory bucket behind the actual storage adapter
// (werk-flow/werkflow-planning#1213). The database function stand-in commits
// like `register_problem_report_file`, and each scenario decides whether its
// answer arrives. A registration with an unknown outcome keeps the staged
// upload, so the retry registers the same file. A committed or refused one
// leaves no staged upload, and two tries at once register one file.
import assert from 'node:assert/strict';
import { CALLER_ID, ORGANIZATION_A, installActionWorld, signInAs, tableRows } from './action-boundary-world';
import { installInMemoryBucket } from './in-memory-bucket';

const bucket = installInMemoryBucket();
const reportId = '12130000-0000-4000-8000-000000000001';
const world = installActionWorld({
  problem_reports: [
    {
      id: reportId,
      organization_id: ORGANIZATION_A,
      reporter_id: CALLER_ID,
      filed_by_id: CALLER_ID,
      originals_deleted_at: null,
    },
  ],
  problem_report_files: [],
});

function commitFile(fileId: string, storagePath: string): void {
  world.tables.problem_report_files?.push({
    id: fileId,
    organization_id: ORGANIZATION_A,
    report_id: reportId,
    storage_path: storagePath,
  });
}

/** What the next registration call does; every later one commits and answers. */
type Registration = 'lost_before_commit' | 'lost_after_commit' | 'refused' | 'answered';
let nextRegistration: Registration = 'answered';
const lostAnswer = { data: null, error: { code: '', message: 'TypeError: fetch failed' } };

world.rpc = ({ name, args }) => {
  if (name === 'queue_storage_purge') return { data: null, error: null };
  assert.equal(name, 'register_problem_report_file');
  const registration = nextRegistration;
  nextRegistration = 'answered';
  if (registration === 'lost_before_commit') return lostAnswer;
  if (registration === 'refused')
    return { data: null, error: { code: 'P0001', message: 'too_many_attachments' } };
  const fileId = String(args.p_file_id);
  if (tableRows(world, 'problem_report_files').some((row) => row.id === fileId)) {
    return { data: null, error: { code: 'P0001', message: 'already_finalized' } };
  }
  commitFile(fileId, String(args.p_storage_path));
  return registration === 'lost_after_commit' ? lostAnswer : { data: null, error: null };
};

const { uploadStagingPath } = await import('@/lib/storage/r2');
const { createProblemReportFileUploadTicket, finalizeProblemReportFileUpload } = await import(
  '@/lib/problem-reports/file-actions'
);

const upload = { body: 'original', contentType: 'image/png' };

/** A new upload whose bytes reached storage; the bucket holds nothing else. */
async function transferFile(stored = upload) {
  const file = {
    organizationId: ORGANIZATION_A,
    reportId,
    kind: 'anhang' as const,
    fileName: 'heizung.png',
  };
  const result = await createProblemReportFileUploadTicket({
    ...file,
    mimeType: 'image/png',
    fileSizeBytes: 8,
  });
  assert.ok(result.success, JSON.stringify(result));
  const { fileId } = result.ticket;
  const path = `${ORGANIZATION_A}/problem-reports/${reportId}/${fileId}/anhang`;
  const stagingPath = uploadStagingPath(ORGANIZATION_A, path);
  bucket.clear();
  bucket.set(stagingPath, stored);
  return {
    fileId,
    path,
    stagingPath,
    finalize: () => finalizeProblemReportFileUpload({ ...file, fileId }),
    registered: () => tableRows(world, 'problem_report_files').filter((row) => row.id === fileId),
  };
}

signInAs(world, 'employee');

// The registration fails once with an unknown outcome and never committed.
const lost = await transferFile();
nextRegistration = 'lost_before_commit';
assert.deepEqual(await lost.finalize(), { success: false, error: 'finalize_failed' });
assert.ok(bucket.has(lost.stagingPath), 'an unknown outcome removed the staged upload');
assert.deepEqual(await lost.finalize(), { success: true }, 'the retry did not register the same file');
assert.equal(lost.registered().length, 1);
assert.deepEqual(
  bucket.get(String(lost.registered()[0]?.storage_path)),
  upload,
  'the retry kept another file',
);
assert.equal(bucket.has(lost.stagingPath), false, 'a committed registration left its staged upload');

// The registration committed, and only its answer got lost: the retry finds it registered.
const committed = await transferFile();
nextRegistration = 'lost_after_commit';
assert.deepEqual(await committed.finalize(), { success: false, error: 'finalize_failed' });
assert.deepEqual(await committed.finalize(), { success: false, error: 'already_finalized' });
assert.equal(committed.registered().length, 1, 'the retry registered the upload twice');
assert.deepEqual(
  [...bucket.keys()],
  [String(committed.registered()[0]?.storage_path)],
  'a registered upload left another object',
);

// A confirmed refusal of the database, and a file the check refuses, leave nothing.
const refused = await transferFile();
nextRegistration = 'refused';
assert.deepEqual(await refused.finalize(), { success: false, error: 'too_many_attachments' });
assert.deepEqual([...bucket.keys()], [], 'a refused registration left its copy or its staged upload');
const empty = await transferFile({ body: '', contentType: 'image/png' });
assert.deepEqual(await empty.finalize(), { success: false, error: 'file_empty' });
assert.deepEqual([...bucket.keys()], [], 'an empty file left its copy or its staged upload');

// Two tries at once register one file and leave one object.
const twice = await transferFile();
const outcomes = await Promise.all([twice.finalize(), twice.finalize()]);
assert.deepEqual(outcomes.map((outcome) => (outcome.success ? 'saved' : outcome.error)).sort(), [
  'already_finalized',
  'saved',
]);
assert.deepEqual(
  [...bucket.keys()],
  twice.registered().map((row) => String(row.storage_path)),
  'two tries at once left another object',
);

// The other try commits and removes the staged upload after this one found no registration.
const readObject = bucket.get.bind(bucket);
const overtaken = await transferFile();
bucket.get = (key) => {
  if (key === overtaken.stagingPath && bucket.delete(key))
    commitFile(overtaken.fileId, `${overtaken.path}-other-try`);
  return readObject(key);
};
assert.deepEqual(
  await overtaken.finalize(),
  { success: false, error: 'already_finalized' },
  'a try the other one overtook reported its upload missing',
);

// The same, and the read that would show the other try's registration fails:
// nothing says the upload is missing.
const unread = await transferFile();
bucket.get = (key) => {
  if (key === unread.stagingPath && bucket.delete(key)) {
    commitFile(unread.fileId, `${unread.path}-other-try`);
    world.failingTables.add('problem_report_files');
  }
  return readObject(key);
};
assert.deepEqual(
  await unread.finalize(),
  { success: false, error: 'load_failed' },
  'a failed read reported the upload missing',
);
world.failingTables.delete('problem_report_files');
assert.deepEqual(await unread.finalize(), { success: false, error: 'already_finalized' });

// An upload that never reached storage is missing.
const absent = await transferFile();
bucket.clear();
assert.deepEqual(await absent.finalize(), { success: false, error: 'file_missing' });
