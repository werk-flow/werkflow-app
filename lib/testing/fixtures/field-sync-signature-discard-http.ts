// The real upload handler, authorization and storage adapter. The SQL concurrency
// test exercises the database's decision and discard functions against each other.
import assert from 'node:assert/strict';
import { S3Client } from '@aws-sdk/client-s3';
import { setSystemTime, spyOn } from 'bun:test';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { installInMemoryBucket } from './in-memory-bucket';

setSystemTime(new Date('2026-12-10T09:00:00.000Z'));
const bucket = installInMemoryBucket();
const jobId = '72400000-0000-4000-8000-000000000001';
const artifactId = '72400000-0000-4000-8000-000000000002';
const documentId = '72400000-0000-4000-8000-00000000000a';
const coworker = '72400000-0000-4000-8000-000000000004';
const path = `${ORGANIZATION_A}/${documentId}/${CALLER_ID}/${artifactId}-~foto`;
bucket.set(path, { body: 'ink', contentType: 'image/png' });

const reservation = {
  organization_id: ORGANIZATION_A,
  artifact_id: artifactId,
  revision_id: '72400000-0000-4000-8000-000000000003',
  document_id: documentId,
  created_by: CALLER_ID,
};
const document = {
  organization_id: ORGANIZATION_A,
  id: documentId,
  category: 'photo',
  uploaded_by: CALLER_ID,
  storage_path: path,
};
const event = {
  organization_id: ORGANIZATION_A,
  actor_id: CALLER_ID,
  event_type: 'permanently_deleted',
  event_payload: { documentId, artifactId, storagePaths: [path], reason: 'discarded_signature_upload' },
};
const assignment = { id: jobId, job_id: jobId, user_id: CALLER_ID, organization_id: ORGANIZATION_A };
const world = installActionWorld({
  jobs: [{ id: jobId, organization_id: ORGANIZATION_A }],
  job_assignments: [assignment],
  work_artifacts: [{ id: artifactId, job_id: jobId, organization_id: ORGANIZATION_A }],
  work_artifact_signature_uploads: [reservation],
  documents: [document],
  document_audit_events: [],
});
world.accessTokens = { worker: CALLER_ID };
signInAs(world, 'employee');

const { POST } = await import('@/app/api/field-sync/v1/uploads/discard-signature/route');
const bearer = { authorization: 'Bearer worker' };
async function discard(body: unknown = { documentId }, headers: Record<string, string> = bearer) {
  const response = await POST(
    new Request('http://localhost/api/field-sync/v1/uploads/discard-signature', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
  );
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const verdict: unknown = await response.json();
  return { status: response.status, verdict };
}

const refused = { status: 403, verdict: { outcome: 'rejected', code: 'forbidden' } };
const retry = { status: 503, verdict: { outcome: 'retry', code: 'unavailable' } };
const replayed = { status: 200, verdict: { outcome: 'replayed', code: 'replayed' } };
const expectedCall = {
  name: 'discard_work_artifact_signature_upload',
  args: { p_actor_id: CALLER_ID, p_organization_id: ORGANIZATION_A, p_document_id: documentId },
};

function commitDiscard() {
  world.tables.work_artifact_signature_uploads = [];
  world.tables.documents = [];
  world.tables.document_audit_events = [event];
  return { data: path, error: null };
}

switch (process.argv[2] ?? '') {
  case 'removed': {
    world.rpc = commitDiscard;
    assert.deepEqual(await discard({ documentId: documentId.toUpperCase() }), {
      status: 200,
      verdict: { outcome: 'accepted', code: 'accepted' },
    });
    assert.equal(bucket.has(path), false);
    assert.deepEqual(await discard({ documentId }, { origin: 'http://localhost' }), replayed);
    assert.deepEqual(world.tables.document_audit_events, [event]);
    world.tables.job_assignments = [];
    assert.deepEqual(await discard(), refused);
    assert.deepEqual(world.rpcCalls, [expectedCall]);
    break;
  }
  case 'used': {
    world.rpc = () => ({ data: null, error: { message: 'work_artifact_signature_in_use' } });
    assert.deepEqual(await discard(), {
      status: 409,
      verdict: { outcome: 'conflict', code: 'version_conflict' },
    });
    assert.deepEqual(world.rpcCalls, [expectedCall]);
    assert.equal(bucket.has(path), true);
    break;
  }
  case 'retained': {
    const { discardUnlinkedWorkArtifactSignature } = await import('@/lib/work-artifacts/actions');
    for (const message of ['document_filed', 'retention_period_running']) {
      world.rpc = () => ({ data: null, error: { code: 'P0001', message } });
      const response = await discard();
      assert.equal(response.status, 409, message);
      assert.deepEqual(response.verdict, { outcome: 'conflict', code: 'office_changed' });
      assert.deepEqual(await discardUnlinkedWorkArtifactSignature(documentId), {
        success: false,
        error: 'work_artifact_signature_cleanup_failed',
      });
      assert.equal(bucket.has(path), true);
    }
    break;
  }
  case 'forbidden': {
    assert.deepEqual(await discard({ documentId, jobId }), {
      status: 400,
      verdict: { outcome: 'rejected', code: 'invalid' },
    });
    assert.deepEqual(await discard({ documentId }, { origin: 'https://other.invalid' }), refused);
    assert.deepEqual(await discard({ documentId: jobId }), refused);
    signInAs(world, null);
    assert.deepEqual(await discard(), refused);
    signInAs(world, 'employee');
    world.tables.job_assignments = [];
    assert.deepEqual(await discard(), refused);
    world.tables.job_assignments = [assignment];
    for (const change of [
      { created_by: coworker },
      { organization_id: ORGANIZATION_B },
      { revision_id: null },
    ]) {
      world.tables.work_artifact_signature_uploads = [{ ...reservation, ...change }];
      assert.deepEqual(await discard(), refused);
    }
    world.tables.work_artifact_signature_uploads = [reservation];
    for (const change of [{ uploaded_by: coworker }, { category: 'report' }, { storage_path: 'ordinary' }]) {
      world.tables.documents = [{ ...document, ...change }];
      assert.deepEqual(await discard(), refused);
    }
    world.tables.documents = [document];
    world.tables.work_artifact_signature_uploads = [];
    assert.deepEqual(await discard(), refused, 'an ordinary job photo has no reservation');
    for (const change of [
      { actor_id: coworker },
      { organization_id: ORGANIZATION_B },
      { event_payload: { ...event.event_payload, reason: 'other' } },
      { event_payload: { ...event.event_payload, documentId: jobId } },
    ]) {
      world.tables.document_audit_events = [{ ...event, ...change }];
      assert.deepEqual(await discard(), refused);
    }
    assert.deepEqual(world.rpcCalls, []);
    assert.equal(bucket.has(path), true);
    break;
  }
  case 'retry': {
    for (const table of [
      'work_artifact_signature_uploads',
      'work_artifacts',
      'jobs',
      'job_assignments',
      'documents',
    ]) {
      world.failingTables.add(table);
      assert.deepEqual(await discard(), retry, table);
      world.failingTables.delete(table);
    }
    assert.deepEqual(world.rpcCalls, []);
    world.rpc = () => {
      commitDiscard();
      return { data: null, error: { message: 'answer lost' } };
    };
    assert.deepEqual(await discard(), retry);
    world.failingTables.add('document_audit_events');
    assert.deepEqual(await discard(), retry);
    assert.equal(bucket.has(path), true);
    world.failingTables.clear();
    spyOn(S3Client.prototype, 'send').mockImplementationOnce(async () => {
      throw new Error('storage unavailable');
    });
    assert.deepEqual(await discard(), retry);
    assert.equal(bucket.has(path), true);
    assert.deepEqual(await discard(), replayed);
    assert.equal(bucket.has(path), false);
    assert.deepEqual(world.rpcCalls, [expectedCall]);
    break;
  }
  default:
    throw new Error('unknown signature discard scenario');
}
