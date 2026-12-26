import { expect, test } from 'bun:test';
import { getDocumentProxy } from 'unpdf';
import {
  jpegFrame,
  JPEG_START,
  JPEG_TABLES,
  jpegSegment,
  JPEG_END,
} from '@/lib/testing/fixtures/synthetic-jpeg';
import { PHOTO_MAX_BYTES } from '@/lib/photo-cases/customer-motifs';
import { PHOTO_CHECK_NOTE, type CasePhoto } from '@/lib/photo-cases/case-page';
import { photoCaseDocument } from '@/lib/photo-cases/case-pdf';
import { renderBusinessDocument } from './render';

const letter = {
  sender: { name: 'Musterbetrieb', addressLines: [], logo: null },
  footerColumns: [],
  stationery: null,
};
const plate: CasePhoto = {
  title: 'Typenschild',
  note: 'Gut zu erkennen',
  reading: [{ label: 'Modell', value: 'MW 320' }],
  documentId: '1',
  url: null,
  gone: null,
};
const sent = {
  sentAt: '2026-12-24T23:10:00Z',
  topic: 'Heizung',
  concern: 'Unten links.',
  checked: true,
  photos: [plate],
  missingMotifs: ['Gerät'],
  siteAddress: null,
  request: { requestNumber: 'ANF-7', callerPhone: '01234', callerAddress: 'Musterweg 1' },
  answers: [],
  missing: null,
};
const jpeg = (width: number, height: number) =>
  Uint8Array.from(
    Buffer.concat([
      JPEG_START,
      JPEG_TABLES,
      jpegFrame(width, height),
      jpegSegment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
      Buffer.from([0x0f]),
      JPEG_END,
    ]),
  );
const source = async (id: string) => ({
  size: PHOTO_MAX_BYTES,
  read: async () => (id === '1' ? jpeg(8, 16) : jpeg(16, 8)),
});
const render = async (data: Parameters<typeof photoCaseDocument>[1], load = source) =>
  renderBusinessDocument(await photoCaseDocument('Erika', data, letter, load));

async function pages(bytes: Uint8Array) {
  const pdf = await getDocumentProxy(bytes.slice());
  const result = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const items = (await page.getTextContent()).items.filter((item) => 'str' in item);
    for (const item of items) expect(item.transform[4] + item.width).toBeLessThan(540);
    const ops = await page.getOperatorList();
    // pdf-lib places the scale before the final skew and the image dependency.
    const images = ops.argsArray.filter(
      (args) =>
        Array.isArray(args) && args.length === 3 && typeof args[0] === 'string' && args[0].startsWith('img_'),
    );
    for (const image of images) {
      const scale: unknown = ops.argsArray[ops.argsArray.indexOf(image) - 3];
      if (!Array.isArray(scale)) throw new Error('Photo scale missing');
      expect(Number(scale[0]) / Number(scale[3])).toBeCloseTo(Number(image[1]) / Number(image[2]));
    }
    expect(images.length).toBeLessThanOrEqual(2);
    result.push({ text: items.map((item) => item.str).join(' '), images });
  }
  return result;
}

test('the first sending and later answers print in order with the check, date and both orientations', async () => {
  const data = {
    ...sent,
    answers: [
      {
        id: '2',
        wanted: 'Bitte die Anzeige.',
        askedAt: sent.sentAt,
        answeredAt: sent.sentAt,
        text: 'Hier ist sie.',
        photos: [{ ...plate, documentId: '2', title: 'Nachgereicht 1', note: null, reading: null }],
      },
    ],
  };
  const bytes = await render(data);
  expect(bytes).toEqual(await render(data));
  const sheets = await pages(bytes);
  expect(sheets.map((s) => s.text).join(' ')).toMatch(
    /Typenschild.*Angefordert am.*Nachgereicht am.*Nachgereicht 1/,
  );
  const text = sheets.map((s) => s.text).join(' ');
  for (const word of [
    'Erika',
    '25.12.2026',
    'ANF-7',
    '01234',
    'Musterweg 1',
    'Heizung',
    'Unten links.',
    PHOTO_CHECK_NOTE,
    'Modell',
    'MW 320',
    'Gut zu erkennen',
    'Ohne Foto: Gerät',
    'Bitte die Anzeige.',
    'Hier ist sie.',
  ])
    expect(text).toContain(word);
  for (const [caption, width, height] of [
    ['Typenschild', 8, 16],
    ['Nachgereicht 1', 16, 8],
  ] as const)
    expect(sheets.find((s) => s.text.includes(caption))?.images).toContainEqual([
      expect.any(String),
      width,
      height,
    ]);
});
for (const [note, checked] of [
  ['Nicht geprüft', false],
  ['Unscharf', true],
] as const)
  test(`a photo marked ${note} prints no reading and only a completed check carries the warning`, async () => {
    const text = (
      await pages(await render({ ...sent, checked, photos: [{ ...plate, note, reading: null }] }))
    )
      .map((s) => s.text)
      .join(' ');
    expect(text).toContain(note);
    expect(text.includes(PHOTO_CHECK_NOTE)).toBe(checked);
    expect(text).not.toContain('Modell');
  });
for (const [name, value] of [
  ['emoji', '🔧'],
  ['script', '暖房'],
  ['controls', '\u0000\u0003\u000b'],
  ['unbroken', 'W'.repeat(2000)],
] as const)
  test(`customer text stays on paper with ${name}`, async () => {
    const sheets = await pages(await render({ ...sent, concern: `Anfang ${value} Ende` }));
    const all = sheets.map((s) => s.text).join(' ');
    expect(all).toContain('Anfang');
    expect(all).toContain('Ende');
    if (name === 'emoji' || name === 'script') expect(all).toContain('?');
    if (name === 'unbroken') expect(all.replaceAll(' ', '')).toContain(value);
  });
test('after the first photo that exceeds the budget no bytes load, even for a smaller photo, and all captions remain', async () => {
  let reads = 0;
  const photos = Array.from({ length: 10 }, (_, i) => ({
    ...plate,
    title: `Bild ${i + 1}`,
    documentId: String(i),
  }));
  const sheets = await pages(
    await render({ ...sent, photos }, async (id) => ({
      size: id === '9' ? 1 : id === '0' ? PHOTO_MAX_BYTES - 1 : PHOTO_MAX_BYTES,
      read: async () => {
        reads++;
        return jpeg(16, 8);
      },
    })),
  );
  expect(reads).toBe(8);
  expect(sheets.length).toBeGreaterThan(1);
  for (const sheet of sheets.slice(1)) {
    expect(sheet.text).toContain('Anfrage ANF-7 · Abgeschickt am 25.12.2026');
    expect(sheet.text).not.toContain('Erika');
  }
  const text = sheets.map((s) => s.text).join(' ');
  expect(text).toContain('Bild 9');
  expect(text).toContain('Bild 10');
  expect(text.match(/siehe Fall in WerkFlow/g)).toHaveLength(2);
  expect(text.match(/MW 320/g)).toHaveLength(10);
});
