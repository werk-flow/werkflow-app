import { describe, expect, test } from 'bun:test';
import {
  customerEntrySchema,
  customerRequest,
  PHOTO_TOPIC_QUESTIONS,
  PHOTO_TOPICS,
  readCustomerConcern,
} from './customer-form';

const EMPTY = { topic: 'anderes', answers: {}, text: '', street: '', postalCode: '', city: '', phone: '' };
const request = (changes: Record<string, unknown>) =>
  customerRequest(customerEntrySchema.parse({ ...EMPTY, ...changes }));

describe("a customer's entry as the Anfrage keeps it", () => {
  test('only the topic is needed', () => {
    expect(request({})).toEqual({
      summary: 'Etwas anderes',
      details: null,
      address: null,
      phone: null,
      answers: {},
    });
  });

  test('the first line names it, the whole text and the answers follow', () => {
    const { summary, details, answers } = request({
      topic: 'wasser',
      text: '  Unter der Spüle tropft es.\nSeit gestern stärker. ',
      answers: { laeuft: 'ja', ort: 'kueche' },
    });
    expect(summary).toBe('Wasser oder Abfluss: Unter der Spüle tropft es.');
    expect(details).toBe(
      'Unter der Spüle tropft es.\nSeit gestern stärker.\n\nLäuft gerade Wasser aus? Ja\nWo ist es? Küche',
    );
    expect(answers).toEqual({ laeuft: 'ja', ort: 'kueche' });
  });

  test('a long first line is cut in the summary and whole in the details', () => {
    const text = 'Die Heizung klopft '.repeat(8).trim();
    const { summary, details } = request({ topic: 'heizung', text });
    expect(summary.length).toBeLessThanOrEqual('Heizung: '.length + 81);
    expect(summary.endsWith('…')).toBe(true);
    expect(details).toBe(text);
  });

  test('an emoji at the cut stays whole, and half of one from any field becomes a sign Postgres takes', () => {
    const letters = 'a'.repeat(79);
    expect(request({ text: `${letters}🔥 und mehr` }).summary).toBe(`Etwas anderes: ${letters}🔥…`);
    const half = '🔥'.slice(0, 1);
    const entry = request({ text: half, street: half, city: half, phone: half });
    // Field by field: `JSON.stringify` escapes a half sign and would hide it.
    const { summary, details, address, phone } = entry;
    expect([summary, details, address, phone].map((value) => value?.isWellFormed())).toEqual(
      Array(4).fill(true),
    );
    expect(entry.details).toBe('\ufffd');
  });

  test('an answer the topic does not offer is dropped', () => {
    expect(request({ topic: 'bad', answers: { wunsch: 'erfunden', laeuft: 'ja' } }).answers).toEqual({});
  });

  test.each([
    [{ street: 'Musterweg 5', postalCode: '12345', city: 'Musterstadt' }, 'Musterweg 5, 12345 Musterstadt'],
    [{ street: 'Musterweg 5' }, 'Musterweg 5'],
    [{ city: 'Musterstadt' }, 'Musterstadt'],
  ])('the address of %p', (changes, address) => {
    expect(request(changes).address).toBe(address);
  });

  test('signs nobody sees are removed, and a line stays a line', () => {
    const { details, address } = request({ text: 'Kalt\u202e\u0000', street: 'Musterweg\n 5\u200b' });
    expect(details).toBe('Kalt');
    expect(address).toBe('Musterweg 5');
  });
});

test('no topic asks more than three questions, and each question has its own id', () => {
  for (const questions of Object.values(PHOTO_TOPIC_QUESTIONS)) {
    expect(questions.length).toBeLessThanOrEqual(3);
    expect(new Set(questions.map(({ id }) => id)).size).toBe(questions.length);
  }
});

describe('the description read back for the office', () => {
  const heating = { topic: 'heizung', answers: { betroffen: 'beides', seit: 'heute' } };
  const pairs = [
    { label: 'Was geht nicht?', value: 'Beides' },
    { label: 'Seit wann ist das so?', value: 'Seit heute' },
  ];

  test('every answer a topic offers comes back as written, apart from the words', () => {
    for (const topic of PHOTO_TOPICS)
      for (const pick of [0, -1]) {
        const answers = Object.fromEntries(
          PHOTO_TOPIC_QUESTIONS[topic].map(({ id, options }) => [id, options.at(pick)?.value]),
        );
        const sent = request({ topic, answers, text: 'Es tropft.\n\nSeit gestern stärker.' });
        const read = readCustomerConcern(topic, sent.answers, sent.details ?? '');
        expect(read.words).toBe('Es tropft.\n\nSeit gestern stärker.');
        expect(read.answers.map(({ label }) => label)).toEqual(
          PHOTO_TOPIC_QUESTIONS[topic].map(({ label }) => label),
        );
        expect(read.below).toBe('');
      }
  });

  test('answers without words, words without answers, and nothing at all', () => {
    expect(readCustomerConcern('heizung', heating.answers, request(heating).details ?? '')).toEqual({
      words: '',
      answers: pairs,
      below: '',
    });
    expect(readCustomerConcern('heizung', {}, 'Es tropft.')).toEqual({
      words: 'Es tropft.',
      answers: [],
      below: '',
    });
    expect(readCustomerConcern('heizung', null, '')).toEqual({ words: '', answers: [], below: '' });
  });

  test('a line the office added below keeps the answers; a changed answer leaves the whole text as it is', () => {
    const details = request({ ...heating, text: 'Es tropft.' }).details ?? '';
    expect(readCustomerConcern('heizung', heating.answers, `${details}\n\nRückruf ab 14 Uhr.`)).toEqual({
      words: 'Es tropft.',
      answers: pairs,
      below: 'Rückruf ab 14 Uhr.',
    });
    for (const edited of [
      details.replace('Seit heute', 'Seit heute früh'),
      details.replace('Beides', 'Die Heizung'),
      details.replace('Beides', 'Beides\nWarmwasser geht wieder'),
      details.replace('\n\n', '\n'),
    ])
      expect(readCustomerConcern('heizung', heating.answers, edited)).toEqual({
        words: edited,
        answers: [],
        below: '',
      });
  });
});
