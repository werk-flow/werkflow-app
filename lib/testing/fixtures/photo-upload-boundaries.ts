// What happens to the bytes of a customer's photo, over the real route handlers, the in-memory database and an
// in-memory bucket: the key comes from the link's row alone, only a clean photo is stored, and nothing of an upload
// that broke off or was refused is registered.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { z } from '@/lib/zod';
import { installActionWorld, ORGANIZATION_A, signInAs } from './action-boundary-world';
import { installInMemoryBucket } from './in-memory-bucket';
import { BARE_JPEG, jpegSegment } from './synthetic-jpeg';

process.env.EMAIL_OTP_HASH_SECRET = 'fixture-secret';
console.error = () => {};

const OWN = 'o'.repeat(43);
const OTHER = 'n'.repeat(43);
const OWN_CASE = '12772000-0000-4000-8000-0000000000c1';
const OTHER_CASE = '12772000-0000-4000-8000-0000000000c2';
const PHOTO = { id: '12772000-0000-4000-8000-00000000000a', topic: 'heizung', slot: 'typenschild' };
const LOCATION = 'GPS 51.0000 N 7.0000 E';
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const keyOf = (caseId: string, id = PHOTO.id) => `${ORGANIZATION_A}/fotos/${caseId}/${id}.jpg`;
const stagingOf = (caseId: string) => keyOf(caseId).replace('/fotos/', '/staging/fotos/');
const OWN_KEY = keyOf(OWN_CASE);
const OWN_UPLOAD = stagingOf(OWN_CASE);

const writes: string[] = [];
const bucket = installInMemoryBucket(writes);
const world = installActionWorld({
  automation_releases: [{ organization_id: ORGANIZATION_A }],
  photo_case_tokens: [
    { token: OWN, case_id: OWN_CASE },
    { token: OTHER, case_id: OTHER_CASE },
  ].map(({ token, case_id }) => ({
    token_hash: hash(token),
    organization_id: ORGANIZATION_A,
    case_id,
    round_id: null,
    expires_at: '2999-01-01T00:00:00.000Z',
  })),
});
signInAs(world, null);
let stored = false;
let refusal: string | null = null;
world.rpc = ({ name }) => {
  if (name === 'consume_rate_limit') return { data: true, error: null };
  if (refusal)
    return { data: null, error: { code: refusal === 'lost' ? '08006' : 'P0001', message: refusal } };
  return { data: name === 'reserve_photo_case_file' ? stored : null, error: null };
};
const handlers = {
  ticket: (await import('@/app/api/fotos/foto-ticket/route')).POST,
  fertig: (await import('@/app/api/fotos/foto-fertig/route')).POST,
  entfernen: (await import('@/app/api/fotos/foto-entfernen/route')).POST,
};

async function call(step: keyof typeof handlers, body: Record<string, unknown>) {
  world.rpcCalls.length = 0;
  writes.length = 0;
  const response = await handlers[step](
    new Request('https://app.example.test/api/fotos/foto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
      body: JSON.stringify(body),
    }),
  );
  const answer: unknown = await response.json();
  return { status: response.status, body: answer };
}
const registered = () =>
  world.rpcCalls.filter(({ name }) => name === 'store_photo_case_file').map(({ args }) => args);
const finish = (token = OWN) => call('fertig', { token, ...PHOTO });
const upload = (body: Uint8Array) => bucket.set(OWN_UPLOAD, { body, contentType: 'image/jpeg' });

// The ticket signs the staging key of the link's own case, with type and length, after both keys were queued.
const ticket = await call('ticket', { token: OWN, id: PHOTO.id.toUpperCase(), sizeBytes: 1234 });
const { uploadUrl } = z.object({ uploadUrl: z.string() }).parse(ticket.body);
const signed = new URL(uploadUrl);
assert.ok(signed.pathname.endsWith(`/${OWN_UPLOAD}`), 'only the staging key is signed');
assert.equal(signed.searchParams.get('X-Amz-SignedHeaders'), 'content-length;content-type;host');
assert.deepEqual(world.rpcCalls.at(-1), {
  name: 'reserve_photo_case_file',
  args: {
    p_organization_id: ORGANIZATION_A,
    p_link_hash: hash(OWN),
    p_file_id: PHOTO.id,
    p_upload_paths: [OWN_UPLOAD, OWN_KEY],
  },
});
assert.deepEqual(await call('ticket', { token: OWN, id: PHOTO.id, sizeBytes: 6 * 1024 * 1024 + 1 }), {
  status: 413,
  body: { error: 'photo_too_large' },
});
assert.deepEqual(
  world.rpcCalls.filter(({ name }) => name !== 'consume_rate_limit'),
  [],
);
// An earlier try had arrived: nothing is sent again.
stored = true;
assert.deepEqual((await call('ticket', { token: OWN, id: PHOTO.id, sizeBytes: 1234 })).body, {
  uploadUrl: null,
});
stored = false;
// A photo replaced between the lookup and reservation must not yield a free upload.
world.tables.photo_case_files = [{ organization_id: ORGANIZATION_A, case_id: OWN_CASE, id: PHOTO.id }];
assert.deepEqual(await call('ticket', { token: OWN, id: PHOTO.id, sizeBytes: 1234 }), {
  status: 409,
  body: { error: 'photo_missing' },
});
world.tables.photo_case_files = [];
// Before the upload arrived there is nothing to finish.
assert.deepEqual(await finish(), { status: 409, body: { error: 'photo_missing' } });

// The link of another case finds nothing under this photo's id.
const withLocation = Buffer.concat([
  BARE_JPEG.subarray(0, 2),
  jpegSegment(0xe1, `Exif\0\0${LOCATION}`),
  jpegSegment(0xe1, `http://ns.adobe.com/xap/1.0/\0${LOCATION}`),
  BARE_JPEG.subarray(2),
  Buffer.from(LOCATION),
]);
upload(withLocation);
assert.deepEqual(await finish(OTHER), { status: 409, body: { error: 'photo_missing' } });
assert.deepEqual([registered(), writes], [[], []]);

// The database decides under its lock: a case sent since the upload, or a link that closed, takes no photo and gives
// none back. The upload stays for the purge the ticket queued.
for (const [name, status] of [
  ['photo_case_received', 409],
  ['photo_link_invalid', 404],
] as const) {
  refusal = name;
  const refused = { status, body: { error: name } };
  assert.deepEqual(await call('ticket', { token: OWN, id: PHOTO.id, sizeBytes: 1234 }), refused);
  assert.deepEqual(await finish(), refused);
  assert.deepEqual(await call('entfernen', { token: OWN, id: PHOTO.id }), refused);
  bucket.delete(OWN_KEY);
}
// The removal won the case lock after the clean copy was written. Both keys stay for the ticket's purge.
refusal = 'photo_missing';
assert.deepEqual(await finish(), { status: 409, body: { error: 'photo_missing' } });
assert.equal(registered().length, 1);
assert.deepEqual(writes, [`put ${OWN_KEY}`]);
bucket.delete(OWN_KEY);

// A removal names the photo inside the link's own case and organization only.
refusal = null;
assert.deepEqual(await call('entfernen', { token: OTHER, id: PHOTO.id }), {
  status: 200,
  body: { removed: true },
});
assert.deepEqual(world.rpcCalls.at(-1), {
  name: 'remove_photo_case_file',
  args: { p_organization_id: ORGANIZATION_A, p_link_hash: hash(OTHER), p_file_id: PHOTO.id },
});

// A registration whose answer is lost keeps the upload, and the repeat registers the same bytes.
refusal = 'lost';
assert.deepEqual(await finish(), { status: 503, body: { error: 'unavailable' } });
assert.deepEqual(writes, [`put ${OWN_KEY}`]);
refusal = null;
upload(Buffer.concat([BARE_JPEG, BARE_JPEG]));
assert.deepEqual(await finish(), { status: 200, body: { stored: true } });
assert.deepEqual(writes, [`delete ${OWN_UPLOAD}`], 'the first copy stays, and the upload goes');
assert.deepEqual(registered(), [
  {
    p_organization_id: ORGANIZATION_A,
    p_link_hash: hash(OWN),
    p_file_id: PHOTO.id,
    p_topic: 'heizung',
    p_slot: 'typenschild',
    p_title: 'Typenschild',
    p_storage_path: OWN_KEY,
    p_size_bytes: BARE_JPEG.length,
  },
]);
const kept = Buffer.from(bucket.get(OWN_KEY)?.body ?? '');
assert.deepEqual(kept, BARE_JPEG);
assert.ok(!kept.includes('GPS') && !kept.includes('Exif'), 'no trace of the location is stored');
assert.deepEqual([...bucket.keys()], [OWN_KEY]);

// Bytes that are no whole photo are refused and removed, and nothing is registered.
bucket.delete(OWN_KEY);
for (const [label, bytes] of [
  ['a renamed PNG', Buffer.from('\x89PNG\r\n\x1a\n', 'latin1')],
  ['a page', Buffer.from('<!DOCTYPE html>')],
  ['a photo cut short', BARE_JPEG.subarray(0, -2)],
  ['more than 6 MB', Buffer.concat([BARE_JPEG, Buffer.alloc(6 * 1024 * 1024)])],
] as const) {
  upload(bytes);
  assert.deepEqual(await finish(), { status: 422, body: { error: 'photo_refused' } }, label);
  assert.deepEqual([registered(), [...bucket.keys()]], [[], []], label);
}
