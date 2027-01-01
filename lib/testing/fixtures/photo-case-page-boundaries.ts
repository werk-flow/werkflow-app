// The real reader of `/automationen/[caseId]` over the in-memory database: an unsent case gives its stage and the
// number of photos and nothing of its content; a sent one gives the photos through the document access, but none the
// office moved to the trash or replaced, each further answer on its own, what the office waits for, what the Anfrage
// became, and why it cannot be deleted. Another organization's case is none.
import assert from 'node:assert/strict';
import { mock, setSystemTime } from 'bun:test';
import { installActionWorld, ORGANIZATION_A, ORGANIZATION_B, signInAs } from './action-boundary-world';
import { photoCaseProgressRow, photoCaseRow } from './photo-case-rows';

const id = (suffix: string) => `12790000-0000-4000-8000-0000000000${suffix}`;
const OPEN_CASE = id('01');
const SENT_CASE = id('02');
const FOREIGN_CASE = id('09');
/** The office asked twice: the customer answered the first request, and the second one is open. */
const ANSWERED = id('51');
const WAITING = id('52');
const ASKED_AT = '2026-12-03T08:00:00.000Z';
const ANSWERED_AT = '2026-12-04T08:00:00.000Z';
const LATER_PHOTO = id('33');
const REQUEST = id('10');
const JOB = id('20');
const AT = '2026-12-02T08:00:00.000Z';
/** The office uploaded a new version of this photo. */
const REPLACED = id('60');

const plateReading = {
  readability: 'lesbar',
  manufacturer: 'Musterwärme',
  model: 'MW 320 Plus',
  built_year: 2019,
  error_code: null,
};

const file = (
  caseId: string,
  slot: string,
  title: string,
  readability: string | null,
  documentId: string,
) => ({
  id: documentId,
  organization_id: ORGANIZATION_A,
  case_id: caseId,
  topic: 'heizung',
  slot,
  title,
  readability,
  // Even a further photo with stored values must show only its date.
  ...(documentId === LATER_PHOTO && plateReading),
  round_id: null,
  created_at: AT,
  document_id: caseId === SENT_CASE ? documentId : null,
  documents:
    caseId === SENT_CASE
      ? {
          deleted_at: documentId === id('32') ? AT : null,
          current_version_number: documentId === REPLACED ? 2 : 1,
        }
      : null,
});
const document = (documentId: string, deletedAt: string | null) => ({
  id: documentId,
  organization_id: ORGANIZATION_A,
  storage_path: `${ORGANIZATION_A}/${documentId}.jpg`,
  display_name: 'Foto.jpg',
  mime_type: 'image/jpeg',
  deleted_at: deletedAt,
});
const request = {
  id: REQUEST,
  organization_id: ORGANIZATION_A,
  request_number: 'ANF-2026-0007',
  client_id: null,
  contact_id: null,
  site_id: null,
  equipment_id: null,
  assigned_to: null,
  caller_name: 'Erika Beispiel',
  caller_phone: '0170 5550109',
  caller_address: 'Musterweg 5, 50667 Köln',
  summary: 'Heizung: Es tropft.',
  details: 'Es tropft.\nSeit gestern.\n\nWas geht nicht? Beides\n\nNachgereicht am 04.12.2026:\nUnten links.',
  status: 'umgewandelt',
  converted_job_id: JOB,
  converted_project_id: null,
  converted_offer_id: null,
};

// Photos of motifs an earlier version asked for: more than the page knows today, and none may be missing.
const FORMER = Array.from({ length: 12 }, (_, index) => id(String(60 + index)));

const world = installActionWorld({
  automation_releases: [ORGANIZATION_A, ORGANIZATION_B].map((organization_id) => ({ organization_id })),
  photo_case_progress: [
    photoCaseRow(OPEN_CASE, ORGANIZATION_A, { link_opened_at: AT, photos_at: AT }),
    photoCaseRow(SENT_CASE, ORGANIZATION_A, { received_at: AT, request_id: REQUEST, topic: 'heizung' }),
    photoCaseRow(FOREIGN_CASE, ORGANIZATION_B, { received_at: AT, request_id: id('11'), topic: 'heizung' }),
  ].map((row) => photoCaseProgressRow(row)),
  photo_cases: [{ id: SENT_CASE, organization_id: ORGANIZATION_A, answers: { betroffen: 'beides' } }],
  photo_case_rounds: [
    {
      id: ANSWERED,
      wanted: 'Typenschild',
      asked_at: ASKED_AT,
      answered_at: ANSWERED_AT,
      answer: 'Unten links.',
      // In one statement with the answer: an answer never shows without the photos that came with it.
      photo_case_files: [file(SENT_CASE, 'eins', 'Nachgereicht 1', null, LATER_PHOTO)],
    },
    {
      id: WAITING,
      wanted: 'Heizkörper',
      asked_at: ANSWERED_AT,
      answered_at: null,
      answer: null,
      photo_case_files: [],
    },
  ].map((round) => ({ ...round, ended_at: null, organization_id: ORGANIZATION_A, case_id: SENT_CASE })),
  photo_case_files: [
    file(OPEN_CASE, 'geraet', 'Ganzes Gerät', 'lesbar', id('41')),
    file(SENT_CASE, 'typenschild', 'Typenschild', 'nicht_zu_sehen', id('32')),
    ...FORMER.map((documentId, index) => file(SENT_CASE, `frueher${index}`, 'Heizkörper', null, documentId)),
    file(SENT_CASE, 'geraet', 'Ganzes Gerät', null, id('31')),
    { ...file(SENT_CASE, 'eins', 'Nachgereicht 1', null, LATER_PHOTO), round_id: ANSWERED },
  ],
  photo_case_tokens: [
    {
      organization_id: ORGANIZATION_A,
      case_id: OPEN_CASE,
      kind: 'link',
      round_id: null,
      expires_at: '2026-12-15T08:00:00.000Z',
    },
    // The first round's link outlives the one of the open request, and leads to nothing that is missing.
    {
      organization_id: ORGANIZATION_A,
      case_id: SENT_CASE,
      kind: 'link',
      round_id: null,
      expires_at: '2026-12-31T08:00:00.000Z',
    },
    {
      organization_id: ORGANIZATION_A,
      case_id: SENT_CASE,
      kind: 'link',
      round_id: WAITING,
      photo_case_rounds: { id: WAITING },
      expires_at: '2026-12-15T08:00:00.000Z',
    },
    // Neither do the links of a request the customer answered or the office took back, however long they hold.
    ...['answered_at', 'withdrawn_at'].map((ended) => ({
      organization_id: ORGANIZATION_A,
      case_id: SENT_CASE,
      kind: 'link',
      round_id: ANSWERED,
      photo_case_rounds: { id: ANSWERED },
      [`photo_case_rounds.${ended}`]: ANSWERED_AT,
      expires_at: '2026-12-31T08:00:00.000Z',
    })),
  ],
  documents: [
    document(id('31'), null),
    document(LATER_PHOTO, null),
    document(id('32'), AT),
    ...FORMER.map((documentId) => document(documentId, null)),
  ],
  client_requests: [request],
  jobs: [{ id: JOB, organization_id: ORGANIZATION_A, job_number: 'A-2026-0031', title: 'Heizung prüfen' }],
});
world.rpc = ({ name }) => ({
  data: name === 'photo_case_deletion_blocker' ? 'photo_case_has_work' : null,
  error: null,
});
let storageAnswers = true;
const storage = { ...(await import('@/lib/storage/r2')) };
mock.module('@/lib/storage/r2', () => ({
  ...storage,
  createSignedDownloadUrl: async ({ path }: { path: string }) => {
    if (!storageAnswers) throw new Error('storage unavailable');
    return `https://storage.example.test/${path}`;
  },
}));
const { readOfficeCase } = await import('@/lib/photo-cases/case-page-server');
const readPhotoCaseDetail = (orgId: string, caseId: string) =>
  readOfficeCase({ orgId, role: 'buero' }, caseId, 'page');
const { readPhotoCasePage } = await import('@/lib/photo-cases/list-page-server');
signInAs(world, 'buero');

// Before the customer sends, only the stage and a number leave the server.
setSystemTime(new Date('2026-12-14T08:00:00.000Z'));
const open = await readPhotoCaseDetail(ORGANIZATION_A, OPEN_CASE);
assert.deepEqual(
  [open?.stage, open?.unsentPhotos, open?.linkExpired, open?.deletable, open?.sent],
  ['fotos', 1, false, true, null],
);
assert.ok(!JSON.stringify(open).includes('Ganzes Gerät'), 'an unsent photo is named');
setSystemTime(new Date('2026-12-16T08:00:00.000Z'));
assert.equal((await readPhotoCaseDetail(ORGANIZATION_A, OPEN_CASE))?.linkExpired, true);

const sent = (await readPhotoCaseDetail(ORGANIZATION_A, SENT_CASE))?.sent;
assert.ok(sent);
assert.deepEqual(
  sent.photos.slice(2).map(({ documentId }) => documentId),
  FORMER,
);
assert.deepEqual(sent.photos.slice(0, 2), [
  {
    documentId: id('31'),
    title: 'Ganzes Gerät',
    note: 'Nicht geprüft',
    reading: null,
    gone: null,
    url: `https://storage.example.test/${ORGANIZATION_A}/${id('31')}.jpg`,
  },
  {
    documentId: id('32'),
    title: 'Typenschild',
    note: 'Das Typenschild ist nicht zu sehen',
    reading: null,
    gone: 'trash',
    url: null,
  },
]);
assert.deepEqual(
  sent.photos.slice(2, 4).map(({ gone, url }) => [gone, url !== null]),
  [
    ['replaced', false],
    [null, true],
  ],
);
assert.deepEqual(sent.missingMotifs, ['Anzeige oder nasse Stelle']);
assert.deepEqual(sent.work, { label: 'Auftrag A-2026-0031', href: '/auftraege/A-2026-0031' });
assert.equal(sent.deletionBlocker, 'photo_case_has_work');
assert.deepEqual([sent.sentAt, sent.missing], [AT, null]);
assert.deepEqual(sent.concern, {
  words: 'Es tropft.\nSeit gestern.',
  answers: [{ label: 'Was geht nicht?', value: 'Beides' }],
  below: '',
});
// The answer stands under its request. Its photo came two days before it was sent and says so; nothing checks it.
const answer = {
  id: ANSWERED,
  wanted: 'Typenschild',
  askedAt: ASKED_AT,
  answeredAt: ANSWERED_AT,
  text: 'Unten links.',
  photos: [
    {
      documentId: LATER_PHOTO,
      title: 'Nachgereicht 1',
      note: 'Vom 02.12.2026',
      reading: null,
      gone: null,
      url: `https://storage.example.test/${ORGANIZATION_A}/${LATER_PHOTO}.jpg`,
    },
  ],
};
assert.deepEqual(sent.answers, [answer]);

// While a request is open the case waits for its customer again, and still shows everything that was sent.
const progress = world.tables.photo_case_progress?.find((row) => row.id === SENT_CASE);
assert.ok(progress);
Object.assign(progress, {
  open_round_id: WAITING,
  request_open: true,
  started_at: ANSWERED_AT,
  received_at: null,
});
const waitingList = () => readPhotoCasePage(ORGANIZATION_A, { stage: 'gesendet', page: 1 });
for (const [at, expired] of [
  ['2026-12-15T07:59:59.999Z', false],
  ['2026-12-15T08:00:00.000Z', true],
] as const) {
  setSystemTime(new Date(at));
  const listed = (await waitingList()).entries.find((entry) => entry.id === SENT_CASE);
  assert.deepEqual([listed?.reminderDue, listed?.linkExpired], [true, expired], at);
}
world.failingTables.add('photo_case_tokens');
await assert.rejects(waitingList(), /photo_case_link_read_failed/);
world.failingTables.delete('photo_case_tokens');
setSystemTime(new Date('2026-12-16T08:00:00.000Z'));
const waiting = await readPhotoCaseDetail(ORGANIZATION_A, SENT_CASE);
assert.deepEqual(
  [waiting?.stage, waiting?.awaitsCustomer, waiting?.unsentPhotos, waiting?.linkExpired],
  ['gesendet', true, 0, true],
);
assert.deepEqual(waiting?.sent, {
  ...sent,
  missing: { id: WAITING, wanted: 'Heizkörper', askedAt: ANSWERED_AT },
});

// The customer answered between the read of the case and the one of its requests: nothing is both answered and missing.
progress.open_round_id = ANSWERED;
const answeredMeanwhile = await readPhotoCaseDetail(ORGANIZATION_A, SENT_CASE);
assert.deepEqual([answeredMeanwhile?.sent?.missing, answeredMeanwhile?.sent?.answers], [null, [answer]]);
progress.open_round_id = WAITING;
// The progress read still names a request that has since been replaced or withdrawn.
const round = world.tables.photo_case_rounds?.find((row) => row.id === WAITING);
assert.ok(round);
for (const withdrawn_at of [null, ANSWERED_AT]) {
  Object.assign(round, { ended_at: ANSWERED_AT, withdrawn_at });
  assert.equal((await readPhotoCaseDetail(ORGANIZATION_A, SENT_CASE))?.sent?.missing, null);
}
Object.assign(round, { ended_at: null, withdrawn_at: null });

// Its link goes to the number the customer left when the office gave none, unless nobody can be reached at it.
for (const [office, left, shown] of [
  [null, '0170 5550109', '0170 5550109'],
  ['0221 5550100', '0170 5550109', '0221 5550100'],
  [null, '0', null],
] as const) {
  Object.assign(progress, { customer_phone: office, client_requests: { caller_phone: left } });
  assert.equal((await readPhotoCaseDetail(ORGANIZATION_A, SENT_CASE))?.customerPhone, shown);
  const listed = await waitingList();
  assert.equal(listed.entries.find(({ id: listedId }) => listedId === SENT_CASE)?.customerPhone, shown);
}

// The reading belongs to the original alone, including after the office restores it from the trash.
const plate = world.tables.photo_case_files?.find((row) => row.id === id('32'));
const original = world.tables.documents?.find((row) => row.id === id('32'));
assert.ok(plate && original);
const readPlate = async () => (await readPhotoCaseDetail(ORGANIZATION_A, SENT_CASE))?.sent?.photos[1];
Object.assign(plate, plateReading);
assert.equal((await readPlate())?.reading, null);
original.deleted_at = null;
plate.documents = { deleted_at: null, current_version_number: 1 };
assert.deepEqual((await readPlate())?.reading, [
  { label: 'Hersteller', value: 'Musterwärme' },
  { label: 'Modell', value: 'MW 320 Plus' },
  { label: 'Baujahr', value: '2019' },
]);
plate.documents = { deleted_at: null, current_version_number: 2 };
assert.equal((await readPlate())?.reading, null);

// A photo whose address fails leaves the rest of the page; any other failed read fails it.
storageAnswers = false;
const withoutPhoto = await readPhotoCaseDetail(ORGANIZATION_A, SENT_CASE);
assert.equal(withoutPhoto?.sent?.photos[0]?.url, null);
for (const table of [
  'photo_case_progress',
  'photo_cases',
  'photo_case_rounds',
  'photo_case_files',
  'photo_case_tokens',
  'client_requests',
  'service_cases',
  'work_request_entries',
  'jobs',
]) {
  world.failingTables.add(table);
  await assert.rejects(readPhotoCaseDetail(ORGANIZATION_A, SENT_CASE), Error, table);
  world.failingTables.delete(table);
}
const successfulRpc = world.rpc;
world.rpc = (call) =>
  call.name === 'photo_case_deletion_blocker'
    ? { data: null, error: { message: 'connection failure' } }
    : successfulRpc(call);
await assert.rejects(readPhotoCaseDetail(ORGANIZATION_A, SENT_CASE), /sent_photo_case_read_failed/);
world.rpc = successfulRpc;

// The same outcome leads to a Servicefall whether it began here or the office added the request to it.
const service = { id: id('23'), case_number: 'SF-2026-0023' };
const work = { label: 'Servicefall SF-2026-0023', href: '/service/faelle/SF-2026-0023' };
world.tables.client_requests = [{ ...request, converted_job_id: null }];
world.tables.service_cases = [{ ...service, organization_id: ORGANIZATION_A, source_request_id: REQUEST }];
assert.deepEqual((await readPhotoCaseDetail(ORGANIZATION_A, SENT_CASE))?.sent?.work, work);
world.tables.service_cases = [];
world.tables.client_requests = [{ ...request, status: 'hinzugefuegt', converted_job_id: null }];
world.tables.work_request_entries = [
  { organization_id: ORGANIZATION_A, request_id: REQUEST, service_cases: service },
];
assert.deepEqual((await readPhotoCaseDetail(ORGANIZATION_A, SENT_CASE))?.sent?.work, work);

// Another organization's case is none, whoever asks for it.
world.rpcCalls.length = 0;
assert.equal(await readPhotoCaseDetail(ORGANIZATION_A, FOREIGN_CASE), null);
assert.equal(await readPhotoCaseDetail(ORGANIZATION_B, SENT_CASE), null);
assert.deepEqual(world.rpcCalls, []);

// An Anfrage links only to its own case. Uploads of a further round count only once sent.
const { readRequestPhotoCase } = await import('@/lib/requests/photo-case');
const office = { orgId: ORGANIZATION_A, role: 'buero' } as const;
const uploaded = { document_id: null };
world.tables.photo_cases = [
  {
    id: SENT_CASE,
    organization_id: ORGANIZATION_A,
    request_id: REQUEST,
    photo_case_files: [uploaded, { document_id: LATER_PHOTO }],
  },
  { id: FOREIGN_CASE, organization_id: ORGANIZATION_B, request_id: id('11'), photo_case_files: [uploaded] },
];
assert.deepEqual(await readRequestPhotoCase(office, REQUEST), { id: SENT_CASE, hasPhotos: true });
assert.equal(await readRequestPhotoCase(office, id('11')), null);
assert.equal(await readRequestPhotoCase({ ...office, role: 'employee' }, REQUEST), null);
assert.equal(await readRequestPhotoCase(office, id('12')), null);
const other = { orgId: ORGANIZATION_B, role: 'admin' } as const;
assert.deepEqual(await readRequestPhotoCase(other, id('11')), { id: FOREIGN_CASE, hasPhotos: false });
world.tables.automation_releases = [{ organization_id: ORGANIZATION_A }];
assert.equal(await readRequestPhotoCase(other, id('11')), null);
for (const table of ['automation_releases', 'photo_cases']) {
  world.failingTables.add(table);
  await assert.rejects(readRequestPhotoCase(office, REQUEST), table);
  world.failingTables.delete(table);
}
