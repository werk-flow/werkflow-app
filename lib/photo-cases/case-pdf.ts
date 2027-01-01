import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import type { BusinessDocument, DocumentBlock } from '@/lib/document-rendering/model';
import { formatGermanDate } from '@/lib/utils';
import { GONE_WORDS, type CasePhoto, type SentPhotoCase } from './case-page';
import { PHOTO_CHECK_NOTE } from './messages';

const PHOTO_BUDGET = 48 * 1024 * 1024;
export type CaseOriginal = { size: number; read: () => Promise<Uint8Array> };
type PrintableCase = Omit<SentPhotoCase, 'client' | 'work' | 'deletionBlocker' | 'request'> & {
  request: Pick<SentPhotoCase['request'], 'requestNumber' | 'callerPhone' | 'callerAddress'>;
};

function caption({ note, reading }: CasePhoto) {
  const fields = Array.isArray(reading)
    ? reading.map(({ label, value }) => `${label}: ${value.replace(/\s+/g, ' ')}`)
    : [reading];
  return [note, ...fields].filter(Boolean).join('\n');
}

/** Use the page's order. Once a photo does not fit, even a small later one stays out. */
export async function photoCaseDocument(
  name: string,
  sent: PrintableCase,
  { sender, footerColumns, stationery }: Pick<BusinessDocument, 'sender' | 'footerColumns' | 'stationery'>,
  source: (id: string) => Promise<CaseOriginal>,
): Promise<BusinessDocument> {
  const { request } = sent;
  const { words, answers, below } = sent.concern;
  const day = formatGermanDate(sent.sentAt);
  const blocks: DocumentBlock[] = [
    {
      heading: name,
      text: [sent.siteAddress ?? request.callerAddress, request.callerPhone, `Abgeschickt am ${day}`]
        .filter(Boolean)
        .join('\n'),
    },
    {
      heading: sent.topic,
      text: words || (answers.length > 0 ? '' : 'Der Kunde hat nichts dazu geschrieben.'),
    },
    ...answers.map(({ label, value }) => ({ heading: label, text: value })),
    ...(below ? [{ text: below }] : []),
  ];
  let remaining = PHOTO_BUDGET;
  async function appendPhotos(photos: CasePhoto[]) {
    for (const photo of photos) {
      if (photo.gone) {
        blocks.push({ heading: photo.title, text: GONE_WORDS[photo.gone] });
        continue;
      }
      const file = remaining > 0 ? await source(photo.documentId) : null;
      const block = { heading: photo.title, text: caption(photo) };
      if (!file || file.size > remaining) {
        remaining = 0;
        blocks.push({
          ...block,
          text: [block.text, 'Foto nicht in dieser PDF, siehe Fall in WerkFlow.'].filter(Boolean).join('\n'),
        });
      } else {
        remaining -= file.size;
        blocks.push({ ...block, jpeg: await file.read() });
      }
    }
  }
  if (sent.checked) blocks.push({ text: PHOTO_CHECK_NOTE });
  await appendPhotos(sent.photos);
  if (sent.missingMotifs.length) blocks.push({ text: `Ohne Foto: ${sent.missingMotifs.join(', ')}.` });
  for (const answer of sent.answers) {
    blocks.push(
      { heading: `Angefordert am ${formatGermanDate(answer.askedAt)}`, text: answer.wanted },
      { heading: `Nachgereicht am ${formatGermanDate(answer.answeredAt)}`, text: answer.text ?? '' },
    );
    await appendPhotos(answer.photos);
  }
  if (sent.missing)
    blocks.push({
      heading: `Angefordert am ${formatGermanDate(sent.missing.askedAt)}`,
      text: sent.missing.wanted,
    });
  return {
    issuedOn: formatBerlinLocalDate(sent.sentAt),
    sender,
    footerColumns,
    stationery,
    title: ['Fotos vor der Fahrt', request.requestNumber].filter(Boolean).join(' · '),
    blocks,
    followingPageHead: [
      ...(request.requestNumber ? [{ label: 'Anfrage', value: request.requestNumber }] : []),
      { label: 'Abgeschickt am', value: day },
    ],
    recipientLines: [],
    metaRows: [],
    openingText: '',
    sections: [],
    totals: null,
    closingText: '',
  };
}
