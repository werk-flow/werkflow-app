// The actual browser helper of a protected personnel upload over the actual
// actions, the in-memory database and an in-memory bucket
// (werk-flow/werkflow-planning#1213). The dialogs start every press as a new
// upload, so the helper itself repeats a finalize whose outcome is unknown,
// once and for the same upload: the file is sent once and registered once.
// When the repeat fails too, or the server refused the upload, the helper
// reports the failure and leaves no staged upload.
import assert from 'node:assert/strict';
import { ORGANIZATION_A, installActionWorld, signInAs, tableRows } from './action-boundary-world';
import { installInMemoryBucket } from './in-memory-bucket';

// Fixture-only value: it keys the upload cleanup token.
process.env.SUPABASE_SECRET_KEY = 'fixture-secret-key';

const bucket = installInMemoryBucket();
const employeeRecordId = '12130000-0000-4000-8000-000000000021';
const world = installActionWorld({
  employee_records: [{ id: employeeRecordId, organization_id: ORGANIZATION_A, user_id: null }],
  documents: [],
  document_audit_events: [],
});

/** The browser's transfer: a PUT to the signed URL stores the body under the URL's key. */
let transfers = 0;
class StoringRequest {
  upload = {};
  status = 0;
  onload: (() => void) | null = null;
  private url = '';
  open(_method: string, url: string) {
    this.url = url;
  }
  setRequestHeader() {}
  send(file: File) {
    void file.text().then((body) => {
      transfers += 1;
      const [, , ...key] = new URL(this.url).pathname.split('/');
      bucket.set(decodeURIComponent(key.join('/')), { body, contentType: file.type });
      this.status = 200;
      this.onload?.();
    });
  }
}
Object.assign(globalThis, { XMLHttpRequest: StoringRequest });

/** What each registration call does, in order; a call past the list commits and answers. */
type Registration =
  | 'lost_before_commit'
  | 'lost_after_commit'
  | 'connection_lost'
  | 'refused'
  | 'refused_unlisted';
let registrations: Registration[] = [];
let registrationCalls = 0;
const lostAnswer = { data: null, error: { code: '', message: 'TypeError: fetch failed' } };

world.rpc = ({ name, args }) => {
  assert.equal(name, 'finalize_personnel_document_metadata');
  registrationCalls += 1;
  const registration = registrations.shift();
  if (registration === 'lost_before_commit') return lostAnswer;
  if (registration === 'refused')
    return { data: null, error: { code: 'P0001', message: 'invalid_document_type' } };
  // A refusal the action does not list answers `mutation_failed`, like an unknown outcome.
  if (registration === 'refused_unlisted')
    return { data: null, error: { code: 'P0001', message: 'a_new_refusal' } };
  const documentId = String(args.p_document_id);
  if (!tableRows(world, 'documents').some((row) => row.id === documentId)) {
    world.tables.documents?.push({
      id: documentId,
      organization_id: ORGANIZATION_A,
      storage_path: String(args.p_storage_path),
      size_bytes: 8,
      mime_type: 'application/pdf',
      current_version_number: 1,
    });
  }
  // The action's own answer gets lost on its way to the browser.
  if (registration === 'connection_lost') throw new TypeError('Failed to fetch');
  return registration === 'lost_after_commit' ? lostAnswer : { data: documentId, error: null };
};

const { uploadPersonnelDocumentDirect } = await import('@/lib/documents/upload-client');

async function upload(answers: Registration[]) {
  registrations = answers;
  registrationCalls = 0;
  transfers = 0;
  bucket.clear();
  world.tables.documents = [];
  const result = await uploadPersonnelDocumentDirect({
    employeeRecordId,
    file: new File(['original'], 'nachweis.pdf', { type: 'application/pdf' }),
    documentType: 'Vertrag',
    accessClass: 'personnel_standard',
    evidenceState: 'valid',
    validUntil: null,
    operationId: crypto.randomUUID(),
  });
  assert.equal(transfers, 1, 'the file was sent again');
  return { result, documents: tableRows(world, 'documents'), objects: [...bucket.keys()] };
}

const isStaged = (key: string) => key.includes('/staging/');

signInAs(world, 'admin');

for (const answer of ['lost_before_commit', 'lost_after_commit', 'connection_lost'] as const) {
  const { result, documents, objects } = await upload([answer]);
  assert.equal(documents.length, 1, `${answer}: the file was not registered exactly once`);
  assert.deepEqual(result, { success: true, data: { documentId: documents[0]?.id } }, answer);
  assert.ok(objects.includes(String(documents[0]?.storage_path)), `${answer}: the registered file is gone`);
  assert.ok(!objects.some(isStaged), `${answer}: the staged upload stayed`);
  assert.equal(registrationCalls, 2, answer);
}

// The repeat fails too: the failure is reported, and the staged upload goes.
const failed = await upload(['lost_before_commit', 'lost_before_commit']);
assert.deepEqual(failed.result, { success: false, error: 'mutation_failed' });
assert.equal(failed.documents.length, 0);
assert.equal(registrationCalls, 2, 'the helper repeated more than once');
assert.ok(!failed.objects.some(isStaged), 'the staged upload stayed');

// A refusal is answered at once.
const refused = await upload(['refused']);
assert.deepEqual(refused.result, { success: false, error: 'invalid_document_type' });
assert.equal(registrationCalls, 1, 'a refused upload was repeated');
assert.deepEqual(refused.objects, []);

// A refusal the helper takes for an unknown outcome discarded the upload: the
// repeat finds nothing, and the first failure is the one to report.
const unlisted = await upload(['refused_unlisted']);
assert.deepEqual(unlisted.result, { success: false, error: 'mutation_failed' });
assert.deepEqual(unlisted.objects, []);
