import { z } from '@/lib/zod';

// What the page behind a photo link asks a customer, and how the office reads the answers on the Anfrage.
// No question asks for a cause or for anything that needs an open device.

export const PHOTO_TOPICS = ['heizung', 'wasser', 'bad', 'anderes'] as const;
export type PhotoTopic = (typeof PHOTO_TOPICS)[number];

export const PHOTO_TOPIC_LABELS: Readonly<Record<PhotoTopic, string>> = {
  heizung: 'Heizung',
  wasser: 'Wasser oder Abfluss',
  bad: 'Bad',
  anderes: 'Etwas anderes',
};

type Question = { id: string; label: string; options: readonly { value: string; label: string }[] };

const SINCE: Question = {
  id: 'seit',
  label: 'Seit wann ist das so?',
  options: [
    { value: 'heute', label: 'Seit heute' },
    { value: 'tage', label: 'Seit ein paar Tagen' },
    { value: 'laenger', label: 'Schon länger' },
  ],
};

/** At most three short questions per topic. */
export const PHOTO_TOPIC_QUESTIONS: Readonly<Record<PhotoTopic, readonly Question[]>> = {
  heizung: [
    {
      id: 'betroffen',
      label: 'Was geht nicht?',
      options: [
        { value: 'heizung', label: 'Die Heizung' },
        { value: 'warmwasser', label: 'Das warme Wasser' },
        { value: 'beides', label: 'Beides' },
      ],
    },
    SINCE,
    {
      id: 'meldung',
      label: 'Zeigt das Gerät eine Meldung an?',
      options: [
        { value: 'ja', label: 'Ja' },
        { value: 'nein', label: 'Nein' },
        { value: 'unklar', label: 'Weiß ich nicht' },
      ],
    },
  ],
  wasser: [
    {
      id: 'laeuft',
      label: 'Läuft gerade Wasser aus?',
      options: [
        { value: 'ja', label: 'Ja' },
        { value: 'nein', label: 'Nein' },
        { value: 'unklar', label: 'Weiß ich nicht' },
      ],
    },
    {
      id: 'ort',
      label: 'Wo ist es?',
      options: [
        { value: 'kueche', label: 'Küche' },
        { value: 'bad', label: 'Bad oder WC' },
        { value: 'keller', label: 'Keller' },
        { value: 'woanders', label: 'Woanders' },
      ],
    },
    SINCE,
  ],
  bad: [
    {
      id: 'wunsch',
      label: 'Worum geht es?',
      options: [
        { value: 'defekt', label: 'Etwas ist kaputt' },
        { value: 'umbau', label: 'Etwas soll neu werden' },
      ],
    },
    {
      id: 'betroffen',
      label: 'Was ist betroffen?',
      options: [
        { value: 'dusche', label: 'Dusche oder Wanne' },
        { value: 'wc', label: 'WC' },
        { value: 'waschbecken', label: 'Waschbecken' },
        { value: 'mehreres', label: 'Mehreres' },
      ],
    },
  ],
  anderes: [],
};

export const CUSTOMER_TEXT_LIMITS = {
  text: 2000,
  street: 200,
  postalCode: 20,
  city: 100,
  phone: 100,
} as const;

/**
 * Control signs other than a line break or a tab have no place in a text the office reads, and Postgres refuses
 * half an emoji.
 */
const CONTROL_SIGNS = /[\p{Cc}\p{Cf}]/gu;
export const typedText = (limit: number): z.ZodType<string, string> =>
  z
    .string()
    .max(limit)
    .transform((text) =>
      text
        .toWellFormed()
        .replace(CONTROL_SIGNS, (sign) => (sign === '\n' || sign === '\t' ? sign : ''))
        .trim(),
    );
const typedLine = (limit: number) => typedText(limit).transform((text) => text.replace(/\s+/g, ' '));

const answersSchema = z.record(z.string().max(20), z.string().max(20));

/** Everything a customer sends. Only the topic is asked for; every other field may stay empty. */
export const customerEntrySchema = z.object({
  topic: z.enum(PHOTO_TOPICS),
  answers: answersSchema,
  text: typedText(CUSTOMER_TEXT_LIMITS.text),
  street: typedLine(CUSTOMER_TEXT_LIMITS.street),
  postalCode: typedLine(CUSTOMER_TEXT_LIMITS.postalCode),
  city: typedLine(CUSTOMER_TEXT_LIMITS.city),
  phone: typedLine(CUSTOMER_TEXT_LIMITS.phone),
});
export type CustomerEntry = z.output<typeof customerEntrySchema>;

const SUMMARY_TEXT_LENGTH = 80;

/** The answers the topic offers, in the order of its questions. */
const givenAnswers = (topic: PhotoTopic, answers: CustomerEntry['answers']) =>
  PHOTO_TOPIC_QUESTIONS[topic].flatMap(({ id, label, options }) => {
    const chosen = options.find((option) => option.value === answers[id]);
    return chosen ? [{ id, label, chosen }] : [];
  });
const answerLines = (given: ReturnType<typeof givenAnswers>) =>
  given.map(({ label, chosen }) => `${label} ${chosen.label}`).join('\n');

/** The entry as the Anfrage keeps it. An answer the topic does not offer is dropped. */
export function customerRequest({ topic, answers, text, street, postalCode, city, phone }: CustomerEntry): {
  summary: string;
  details: string | null;
  address: string | null;
  phone: string | null;
  answers: Record<string, string>;
} {
  const given = givenAnswers(topic, answers);
  const [firstLine = ''] = text.split('\n');
  // By whole signs: a cut inside an emoji would leave half of it.
  const signs = Array.from(firstLine);
  const start =
    signs.length > SUMMARY_TEXT_LENGTH
      ? `${signs.slice(0, SUMMARY_TEXT_LENGTH).join('').trimEnd()}…`
      : firstLine;
  const details = [text, answerLines(given)].filter(Boolean).join('\n\n');
  // „Straße 5, 12345 Ort“ is the form in which a new customer's first Einsatzort takes the address.
  const address = [street, [postalCode, city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return {
    summary: [PHOTO_TOPIC_LABELS[topic], start].filter(Boolean).join(': '),
    details: details || null,
    address: address || null,
    phone: phone || null,
    answers: Object.fromEntries(given.map(({ id, chosen }) => [id, chosen.value])),
  };
}

/** The Anfrage's description, read back: the customer's own words, the answers, and what the office wrote below. */
export type CustomerConcern = { words: string; answers: { label: string; value: string }[]; below: string };

/**
 * The office can edit the description, so the answers stand apart only while a paragraph holds exactly the lines
 * `customerRequest` wrote for the stored ones. Everything else stays text, as it is.
 */
export function readCustomerConcern(
  topic: PhotoTopic,
  stored: unknown,
  description: string,
): CustomerConcern {
  const answers = givenAnswers(topic, answersSchema.catch({}).parse(stored));
  const paragraphs = description.split('\n\n');
  // The answers follow the customer's words, so the last such paragraph is theirs.
  const at = answers.length > 0 ? paragraphs.lastIndexOf(answerLines(answers)) : -1;
  if (at < 0) return { words: description, answers: [], below: '' };
  return {
    words: paragraphs.slice(0, at).join('\n\n'),
    answers: answers.map(({ label, chosen }) => ({ label, value: chosen.label })),
    below: paragraphs.slice(at + 1).join('\n\n'),
  };
}
