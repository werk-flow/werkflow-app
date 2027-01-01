import { expect, test } from 'bun:test';
import { getDocumentProxy, getResolvedPDFJS } from 'unpdf';
import { readPages, stationeryPng } from '@/lib/testing/fixtures/rendered-pages';
import * as picture from '@/lib/testing/fixtures/synthetic-jpeg';
import { PHOTO_MAX_BYTES } from '@/lib/photo-cases/customer-motifs';
import type { CasePhoto } from '@/lib/photo-cases/case-page';
import { PHOTO_CHECK_NOTE } from '@/lib/photo-cases/messages';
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
  concern: { words: 'Unten links.', answers: [], below: '' },
  checked: true,
  photos: [plate],
  missingMotifs: ['Gerät'],
  siteAddress: null,
  request: { requestNumber: 'ANF-7', callerPhone: '01234', callerAddress: 'Musterweg 1' },
  answers: [],
  missing: null,
};
const scan = picture.jpegSegment(0xda, Buffer.from([1, 1, 0, 0, 63, 0]));
const jpeg = (width: number, height: number) => {
  const { JPEG_START, JPEG_TABLES, jpegFrame, JPEG_END } = picture;
  const frame = jpegFrame(width, height);
  return Buffer.concat([JPEG_START, JPEG_TABLES, frame, scan, Buffer.from([0x0f]), JPEG_END]);
};
const source = async (id: string) => ({
  size: PHOTO_MAX_BYTES,
  read: async () => (id === '1' ? jpeg(8, 16) : jpeg(16, 8)),
});
const render = async (data: Parameters<typeof photoCaseDocument>[1], load = source) =>
  renderBusinessDocument(await photoCaseDocument('Erika', data, letter, load));

async function pages(bytes: Uint8Array) {
  const { OPS } = await getResolvedPDFJS();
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
    const rules = ops.fnArray.filter((op) => op === OPS.constructPath).length;
    result.push({ text: items.map((item) => item.str).join(' '), images, rules });
  }
  return result;
}

test('the longest stored readings fit under their photo on narrow stationery', async () => {
  const reading = [
    { label: 'Hersteller', value: 'W'.repeat(60) },
    { label: 'Modell', value: 'M'.repeat(60) },
    { label: 'Baujahr', value: '2100' },
    { label: 'Angezeigter Code', value: 'X'.repeat(20) },
  ];
  const model = await photoCaseDocument(
    'Erika',
    { ...sent, photos: [{ ...plate, reading }] },
    letter,
    source,
  );
  const file = { format: 'png' as const, bytes: stationeryPng() };
  const margins = { topMm: 20, rightMm: 20, bottomMm: 20, leftMm: 70 };
  model.stationery = { firstPage: { file, margins }, followingPages: { file, margins } };
  const sheets = await readPages(await renderBusinessDocument(model));
  const caption = sheets.find((lines) => lines.some((line) => line.text === plate.title));
  const words = caption
    ?.map((line) => line.text)
    .join('')
    .replaceAll(' ', '');
  for (const { value } of reading) expect(words).toContain(value);
});

test('the case title clears a wrapped company name and its address beside the logo', async () => {
  const model = await photoCaseDocument('Erika', sent, letter, source);
  model.sender = {
    name: 'Haustechnik '.repeat(15).trim(),
    addressLines: ['Musterweg 2', '12345 Musterstadt'],
    logo: { format: 'png', bytes: stationeryPng() },
  };
  const [lines] = await readPages(await renderBusinessDocument(model));
  const top = (text: string) => lines?.find((line) => line.text === text)?.top ?? NaN;
  expect(top(model.title)).toBeGreaterThan(top('12345 Musterstadt') + 15);
});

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
  const text = sheets.map((s) => s.text).join(' ');
  expect(text).toMatch(/Erika.*Musterweg 1.*01234.*25\.12\.2026.*Heizung.*Unten links\./);
  expect(text).toContain('ANF-7');
  expect(text).toContain(PHOTO_CHECK_NOTE);
  expect(text).toMatch(/Typenschild.*Gut zu erkennen.*Modell.*MW 320.*Ohne Foto: Gerät/);
  expect(text).toMatch(
    /Angefordert am.*Bitte die Anzeige\..*Nachgereicht am.*Hier ist sie\..*Nachgereicht 1/,
  );
  expect(text.indexOf('Typenschild')).toBeLessThan(text.indexOf('Angefordert am'));
  for (const [caption, width, height] of [
    ['Typenschild', 8, 16],
    ['Nachgereicht 1', 16, 8],
  ] as const) {
    const sheet = sheets.find((s) => s.text.includes(caption));
    expect(sheet?.images).toContainEqual([expect.any(String), width, height]);
  }
});
test("each answer stands under its question, between the customer's words and what the office added", async () => {
  const printed = async (concern: typeof answered) => {
    const [first] = await readPages(
      await renderBusinessDocument(await photoCaseDocument('Erika', { ...sent, concern }, letter, source)),
    );
    return first?.map(({ text }) => text) ?? [];
  };
  const answered = {
    words: 'Unten links.',
    answers: [
      { label: 'Was geht nicht?', value: 'Beides' },
      { label: 'Seit wann ist das so?', value: 'Seit heute' },
    ],
    below: 'Rückruf ab 14 Uhr.',
  };
  const pairs = ['Was geht nicht?', 'Beides', 'Seit wann ist das so?', 'Seit heute'];
  const lines = await printed(answered);
  const from = lines.indexOf('Heizung');
  expect(lines.slice(from, from + 7)).toEqual(['Heizung', 'Unten links.', ...pairs, 'Rückruf ab 14 Uhr.']);
  const withoutWords = await printed({ ...answered, words: '', below: '' });
  expect(withoutWords.slice(withoutWords.indexOf('Heizung')).slice(0, 5)).toEqual(['Heizung', ...pairs]);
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
    const sheets = await pages(
      await render({ ...sent, concern: { ...sent.concern, words: `Anfang ${value} Ende` } }),
    );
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
  expect(sheets[1]?.images).toHaveLength(2);
  expect(sheets[1]?.rules).toBe(2); // One below the page head and one between the photos.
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
