import assert from 'node:assert/strict';
import { mock, spyOn } from 'bun:test';
import { extractText, getDocumentProxy } from 'unpdf';
import { installActionWorld, ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { photoCaseProgressRow, photoCaseRow } from './photo-case-rows';
import { BARE_JPEG } from './synthetic-jpeg';

const id = (n: number) => `12800000-0000-4000-8000-00000000000${n}`;
const sent = { received_at: '2026-12-24T11:00:00Z', request_id: id(3), topic: 'heizung' };
const organization_id = ORGANIZATION_A;
const original = { deleted_at: null, current_version_number: 1 };
const world = installActionWorld({
  automation_releases: [{ organization_id }],
  photo_case_progress: [
    photoCaseProgressRow(photoCaseRow(id(1), organization_id, sent)),
    photoCaseProgressRow(photoCaseRow(id(2), organization_id)),
    photoCaseProgressRow(photoCaseRow(id(4), ORGANIZATION_B, sent)),
  ],
  photo_cases: [{ id: id(1), organization_id, answers: null }],
  client_requests: [
    {
      organization_id,
      id: id(3),
      request_number: 'ANF-2026-0007',
      details: 'Im Keller.',
      status: 'offen',
      client_id: null,
      site_id: null,
      contact_id: null,
      equipment_id: null,
      assigned_to: null,
      converted_job_id: null,
      converted_project_id: null,
      converted_offer_id: null,
    },
  ],
  photo_case_files: [
    original,
    { ...original, deleted_at: sent.received_at },
    { ...original, current_version_number: 2 },
  ].map((documents, index) => ({
    organization_id,
    case_id: id(1),
    round_id: null,
    id: id(index + 5),
    document_id: id(index + 5),
    slot: ['geraet', 'typenschild', 'anzeige'][index],
    title: `Foto ${index}`,
    readability: index === 0 ? null : 'lesbar',
    model: index === 0 ? null : 'Altmodell',
    documents,
  })),
  documents: [
    {
      organization_id,
      id: id(5),
      ...original,
      storage_path: `${organization_id}/bild.jpg`,
      size_bytes: BARE_JPEG.length,
      mime_type: 'image/jpeg',
    },
  ],
});
const { getReadRequestSignal } = await import('@/lib/data/read-request-cache');
let caseSignal: AbortSignal | undefined;
world.rpc = () => {
  caseSignal = getReadRequestSignal();
  return { data: null, error: null };
};
let reads = 0;
let photo: Uint8Array | null = null;
const storage = await import('@/lib/storage/r2');
mock.module('@/lib/storage/r2', () => ({
  ...storage,
  readStorageObject: async () => {
    reads++;
    if (!photo) throw new Error('missing');
    return photo;
  },
}));
const { GET } = await import('@/app/api/automationen/[caseId]/pdf/route');
const get = async (caseId = id(1)) => {
  const request = new Request('https://example.test/');
  const response = await GET(request, { params: Promise.resolve({ caseId }) });
  if (response.ok) assert.equal(caseSignal, request.signal, 'the case read must stop with its GET');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  return response;
};
async function refused(caseId = id(1), status = 404) {
  const response = await get(caseId);
  assert.equal(response.status, status, caseId);
  assert.equal(await response.text(), '');
}
world.callerId = null;
await refused();
signInAs(world, 'employee');
await refused();
signInAs(world, 'admin');
const cached = await import('@/lib/data/cached');
for (const read of ['getUserWithMemberships', 'getCachedMemberships'] as const) {
  const unavailable = spyOn(cached, read).mockRejectedValueOnce(new Error('read_failed'));
  await refused(id(1), 500);
  unavailable.mockRestore();
}
for (const key of [id(2), id(4), id(9), 'bad']) await refused(key);
world.failingTables.add('automation_releases');
await refused(id(1), 500);
world.failingTables.clear();
world.tables.automation_releases = [];
await refused();
world.tables.automation_releases = [{ organization_id }];
world.failingTables.add('personnel_documents');
await refused(id(1), 500);
world.failingTables.clear();
assert.equal(reads, 0);
await refused(id(1), 500);
photo = new Uint8Array(BARE_JPEG.length);
await refused(id(1), 500);
photo = Uint8Array.from(BARE_JPEG);
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  const response = await get();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.equal(response.headers.get('content-disposition'), 'inline; filename="ANF-2026-0007.pdf"');
  const { text } = await extractText(await getDocumentProxy(new Uint8Array(await response.arrayBuffer())), {
    mergePages: true,
  });
  assert.match(text, /Im Keller\./);
  assert.match(text, /Foto 0/);
  assert.match(text, /Foto 1\s+Dieses Foto liegt im Papierkorb\./);
  assert.match(text, /Foto 2\s+Dieses Foto wurde ersetzt\. Die neue Version liegt bei der Anfrage\./);
  assert.doesNotMatch(text, /Gut zu erkennen|Altmodell/);
}
assert.equal(reads, 4);

// The case still reports the original, but it was replaced before the document lookup.
const storedPhoto = world.tables.documents?.find((row) => row.id === id(5));
assert.ok(storedPhoto);
storedPhoto.current_version_number = 2;
await refused(id(1), 500);
assert.equal(reads, 4, 'a replacement must never reach storage');
