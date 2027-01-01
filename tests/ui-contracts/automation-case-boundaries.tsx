import { useEffect, useState } from 'react';
import { CaseContent } from '@/components/automationen/case-content';
import type { AnsweredRequest, PhotoCaseDetail, SentPhotoCase } from '@/lib/photo-cases/case-page';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

const ORGANIZATION = '12790000-0000-4000-8000-0000000000aa';
/** One colored pixel: a photo the browser can show. */
const PHOTO = 'data:image/gif;base64,R0lGODlhAQABAIAAAMLCwgAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==';

const open: PhotoCaseDetail = {
  id: '12790000-0000-4000-8000-000000000001',
  customerName: 'Erika Beispiel',
  customerPhone: '0170 5550109',
  stageDate: '2026-12-20T08:00:00.000Z',
  awaitsCustomer: true,
  reminderDue: false,
  unsentPhotos: 2,
  deletable: true,
  stage: 'geprueft',
  linkExpired: false,
  sent: null,
};
const sent: SentPhotoCase = {
  sentAt: '2026-12-24T08:00:00.000Z',
  topic: 'Heizung',
  photos: [
    {
      documentId: 'geraet',
      title: 'Ganzes Gerät',
      note: 'Gut zu erkennen',
      reading: null,
      gone: null,
      url: PHOTO,
    },
    {
      documentId: 'schild',
      title: 'Typenschild',
      note: 'Unscharf',
      reading: null,
      gone: null,
      url: 'data:image/gif,x',
    },
  ],
  checked: true,
  missingMotifs: ['Anzeige oder nasse Stelle'],
  request: {
    id: '12790000-0000-4000-8000-000000000010',
    organizationId: ORGANIZATION,
    requestNumber: 'ANF-2026-0007',
    clientId: null,
    contactId: null,
    siteId: null,
    equipmentId: null,
    callerName: 'Erika Beispiel',
    callerPhone: '0170 5550109',
    callerEmail: null,
    callerAddress: 'Musterweg 5, 12345 Musterstadt',
    summary: 'Heizung',
    details: 'Bitte <b>schnell</b>: https://boese.example.test/klick',
    category: 'sonstiges',
    urgency: 'normal',
    source: 'sonstiges',
    status: 'offen',
    assignedTo: null,
    receivedAt: '2026-12-24T08:00:00.000Z',
    callbackDueAt: null,
    closedReason: null,
    closedNote: null,
    closedBy: null,
    closedAt: null,
    convertedJobId: null,
    convertedProjectId: null,
    convertedOfferId: null,
    convertedBy: null,
    convertedAt: null,
    createdBy: null,
    createdAt: '2026-12-24T08:00:00.000Z',
    updatedAt: '2026-12-24T08:00:00.000Z',
  },
  concern: {
    words: 'Bitte <b>schnell</b>: https://boese.example.test/klick',
    answers: [
      { label: 'Was geht nicht?', value: 'Die Heizung' },
      { label: 'Seit wann ist das so?', value: 'Seit heute' },
      { label: 'Zeigt das Gerät eine Meldung an?', value: 'Weiß ich nicht' },
    ],
    below: '',
  },
  answers: [],
  missing: null,
  client: null,
  siteAddress: null,
  work: null,
  deletionBlocker: null,
};
const sentCase: PhotoCaseDetail = {
  ...open,
  awaitsCustomer: false,
  unsentPhotos: 0,
  stage: 'bereit',
  stageDate: '2026-12-24T08:00:00.000Z',
  sent,
};
const closedRequest: SentPhotoCase['request'] = {
  ...sent.request,
  status: 'geschlossen',
  updatedAt: '2026-12-25T09:00:00.000Z',
};
/** The office asked for something further, and the customer has not answered. */
const asked: PhotoCaseDetail = {
  ...sentCase,
  awaitsCustomer: true,
  stage: 'geoeffnet',
  stageDate: '2026-12-26T08:00:00.000Z',
  sent: {
    ...sent,
    missing: {
      id: '12790000-0000-4000-8000-000000000021',
      wanted: 'Das <b>Typenschild</b>: https://boese.example.test/schild',
      askedAt: '2026-12-25T08:00:00.000Z',
    },
  },
};
/** The customer answered what the office had asked for. */
const laterAnswer: AnsweredRequest = {
  id: '12790000-0000-4000-8000-000000000021',
  wanted: 'Typenschild',
  askedAt: '2026-12-25T08:00:00.000Z',
  answeredAt: '2026-12-26T08:00:00.000Z',
  text: 'Es klebt <i>unten</i>.',
  photos: [
    {
      documentId: 'spaeter',
      title: 'Nachgereicht 1',
      note: 'Vom 25.12.2026',
      reading: null,
      gone: null,
      url: PHOTO,
    },
  ],
};
const plate = { documentId: 'schild', title: 'Typenschild', gone: null, url: PHOTO, reading: null };
/** A refreshed address can restore the image before the check supplies its reading. */
function plateCase(url: string, year: string | null): PhotoCaseDetail {
  return {
    ...sentCase,
    sent: {
      ...sent,
      photos: [
        {
          ...plate,
          note: 'Gut zu erkennen',
          reading: year ? [{ label: 'Baujahr', value: year }] : 'Keine Angaben abgelesen',
          url,
        },
      ],
    },
  };
}

const READS: Readonly<Record<string, PhotoCaseDetail | null>> = {
  'edited-concern': {
    ...sentCase,
    sent: { ...sent, concern: { words: 'Was geht nicht? Alles\nSeit heute', answers: [], below: '' } },
  },
  'noted-concern': {
    ...sentCase,
    sent: { ...sent, concern: { ...sent.concern, words: '', below: 'Rückruf ab 14 Uhr.' } },
  },
  'no-concern': { ...sentCase, sent: { ...sent, concern: { words: '', answers: [], below: '' } } },
  // The sent case before the check of its last photo; the other photo was checked already.
  'plate-unchecked': {
    ...sentCase,
    sent: {
      ...sent,
      photos: sent.photos.map((photo) =>
        photo.documentId === 'schild' ? { ...photo, note: 'Nicht geprüft' } : photo,
      ),
    },
  },
  'plate-expired': plateCase('data:image/gif,x', null),
  'plate-renewed': plateCase(PHOTO, null),
  'plate-year': plateCase(PHOTO, '2019'),
  open,
  due: { ...open, unsentPhotos: 0, stage: 'gesendet', reminderDue: true },
  expired: { ...open, unsentPhotos: 1, reminderDue: true, linkExpired: true },
  sent: sentCase,
  'sent-without-address': {
    ...sentCase,
    sent: { ...sent, request: { ...sent.request, callerAddress: null } },
  },
  closed: { ...sentCase, sent: { ...sent, request: closedRequest } },
  'corrected-phone': {
    ...sentCase,
    sent: { ...sent, request: { ...closedRequest, callerPhone: '0170 5550110' } },
  },
  checked: {
    ...sentCase,
    sent: {
      ...sent,
      missingMotifs: [],
      photos: [
        {
          documentId: 'schild',
          title: 'Typenschild',
          note: 'Gut zu erkennen',
          gone: null,
          url: PHOTO,
          reading: [
            { label: 'Hersteller', value: '<b>https://beispiel.test</b>' },
            { label: 'Modell', value: 'MW320PlusX'.repeat(6) },
            { label: 'Baujahr', value: '2019' },
          ],
        },
        {
          documentId: 'anzeige',
          title: 'Anzeige oder nasse Stelle',
          note: 'Gut zu erkennen',
          gone: null,
          url: PHOTO,
          reading: [{ label: 'Angezeigter Code', value: 'F.28' }],
        },
      ],
    },
  },
  asked,
  'asked-due': { ...asked, stage: 'gesendet', reminderDue: true },
  'asked-by-another': {
    ...asked,
    sent: {
      ...sent,
      missing: {
        id: '12790000-0000-4000-8000-000000000022',
        wanted: 'Zählerstand',
        askedAt: '2026-12-26T08:00:00.000Z',
      },
    },
  },
  answered: {
    ...sentCase,
    stageDate: laterAnswer.answeredAt,
    sent: { ...sent, answers: [laterAnswer] },
  },
  replaced: {
    ...sentCase,
    sent: { ...sent, photos: sent.photos.map((photo) => ({ ...photo, gone: 'replaced', url: null })) },
  },
  converted: {
    ...sentCase,
    deletable: false,
    sent: {
      ...sent,
      request: { ...sent.request, callerPhone: '0', status: 'umgewandelt' },
      work: { label: 'Auftrag A-2026-0031', href: '/auftraege/A-2026-0031' },
      deletionBlocker: 'photo_case_has_work',
    },
  },
  failed: null,
};

/** The page after its server read; an event names the next read, and a refresh brings the sent case. */
export function AutomationCaseContractFixture() {
  const [read, setRead] = useState<PhotoCaseDetail | null>(open);
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    const next = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      // A new visit has no earlier read to keep.
      if (event.detail === 'failed-first') setVisit((count) => count + 1);
      setRead(READS[String(event.detail)] ?? null);
    };
    const refresh = () => setRead({ ...sentCase });
    window.addEventListener('contract-case-read', next);
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => {
      window.removeEventListener('contract-case-read', next);
      window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
    };
  }, []);
  return (
    <main>
      <h1>Komponentenverträge</h1>
      <CaseContent key={visit} organizationId={ORGANIZATION} caseId={open.id} data={read} />
    </main>
  );
}
