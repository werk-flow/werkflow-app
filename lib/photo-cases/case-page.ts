import type { RequestWork } from '@/lib/requests/outcome';
import type { Tables } from '@werkflow/database-types';
import type { ClientRequest } from '@/lib/requests/types';
import { formatGermanDate } from '@/lib/utils';
import type { PhotoTopic } from './customer-form';
import { PHOTO_MOTIFS } from './customer-motifs';
import type { PhotoCaseListEntry } from './list-page';
import type { PhotoReadability } from './photo-check';
import type { PhotoCaseStage } from './stages';

/** A photo the customer sent: a document of the Anfrage. */
export type CasePhoto = {
  documentId: string;
  title: string;
  /** What the office reads under the title: what the check said, or when a photo came that nothing checks. */
  note: string | null;
  /** What the check copied, or a sentence when it found nothing to copy. */
  reading: { label: string; value: string }[] | string | null;
  /** The office moved the photo to the trash or replaced it, so the page shows no picture. */
  gone: 'trash' | 'replaced' | null;
  /** Where the browser loads the original for a short time; null when that address could not be made. */
  url: string | null;
};

/** Under „Fotos“ of a case with a checked photo, which most of them are. */
export const PHOTO_CHECK_NOTE =
  'Die Hinweise und Angaben unter den Fotos kommen von der KI und können falsch sein.';

export const GONE_WORDS: Readonly<Record<NonNullable<CasePhoto['gone']>, string>> = {
  trash: 'Dieses Foto liegt im Papierkorb.',
  replaced: 'Dieses Foto wurde ersetzt. Die neue Version liegt bei der Anfrage.',
};

/** What the office asked for after the first sending. */
export type FurtherRequest = { id: string; wanted: string; askedAt: string };
/** The customer's answer to it. */
export type AnsweredRequest = FurtherRequest & {
  answeredAt: string;
  text: string | null;
  photos: CasePhoto[];
};

/** What the customer sent, and the Anfrage it became. */
export type SentPhotoCase = {
  sentAt: string;
  topic: string;
  photos: CasePhoto[];
  /** At least one hint under a photo comes from the KI. */
  checked: boolean;
  /** The motifs the customer sent no photo of. */
  missingMotifs: string[];
  request: ClientRequest;
  /** The Anfrage's description without the further answers, which stand on their own. */
  concern: string;
  /** What the customer sent later, the last one first. */
  answers: AnsweredRequest[];
  /** What the office waits for. Null when nothing is missing. */
  missing: FurtherRequest | null;
  /** The customer in „Kunden“ the Anfrage was matched to. */
  client: { id: string; name: string } | null;
  siteAddress: string | null;
  /** The work the Anfrage became or was added to. */
  work: RequestWork | null;
  /** The refusal that keeps the case from being deleted, a key of `PHOTO_CASE_REFUSALS`. */
  deletionBlocker: string | null;
};

/** One customer's case. Before it is sent, nothing of its content is here: only the stage and how many photos came. */
export type PhotoCaseDetail = PhotoCaseListEntry & {
  stage: PhotoCaseStage;
  /** Every link for what is still to be sent ran out, so the customer can open none. */
  linkExpired: boolean;
  sent: SentPhotoCase | null;
};

const CHECK_WORDS: Readonly<Record<Exclude<PhotoReadability, 'nicht_zu_sehen'>, string>> = {
  lesbar: 'Gut zu erkennen',
  unscharf: 'Unscharf',
  zu_dunkel: 'Zu dunkel',
  spiegelt: 'Spiegelt',
  abgeschnitten: 'Etwas ist abgeschnitten',
};

/** The result of a photo's check in plain words; null is a check that is missing. */
export function photoCheckWords(readability: PhotoReadability | null, wanted: string | undefined): string {
  if (readability === null) return 'Nicht geprüft';
  if (readability !== 'nicht_zu_sehen') return CHECK_WORDS[readability];
  const thing = wanted ?? 'das Motiv';
  return `${thing.charAt(0).toUpperCase()}${thing.slice(1)} ist nicht zu sehen`;
}

type CheckedPhoto = Pick<
  Tables<'photo_case_files'>,
  'slot' | 'readability' | 'manufacturer' | 'model' | 'built_year' | 'error_code'
>;

/** Only a readable original can carry values. The display motif also accepts a wet spot. */
export function photoReading(
  file: CheckedPhoto,
  gone: CasePhoto['gone'],
  expectsValues: boolean,
): CasePhoto['reading'] {
  if (gone || file.readability !== 'lesbar') return null;
  const values = [
    { label: 'Hersteller', value: file.manufacturer },
    { label: 'Modell', value: file.model },
    { label: 'Baujahr', value: file.built_year },
    { label: 'Angezeigter Code', value: file.error_code },
  ].flatMap(({ label, value }) => (value === null ? [] : [{ label, value: String(value) }]));
  if (values.length) return values;
  if (!expectsValues) return null;
  return file.slot === 'anzeige' ? 'Kein Code abgelesen' : 'Keine Angaben abgelesen';
}

/** The titles of the topic's motifs without a photo, in the order the customer was asked. */
export const missingMotifs = (topic: PhotoTopic, slots: readonly string[]): string[] =>
  PHOTO_MOTIFS[topic].filter(({ slot }) => !slots.includes(slot)).map(({ title }) => title);

/** The words before a further answer in the Anfrage's description; public.send_photo_case_round writes the same. */
const answerInDetails = ({ answeredAt, text }: Pick<AnsweredRequest, 'answeredAt' | 'text'>): string =>
  `Nachgereicht am ${formatGermanDate(answeredAt)}:\n${text}`;

/**
 * The description without the further answers. One the office changed since stays: it is no longer only the customer's.
 * An answer goes only as whole paragraphs, so „Druck 1“ never takes the start of a corrected „Druck 15 bar“.
 */
export const concernOf = (
  details: string | null,
  answers: readonly Pick<AnsweredRequest, 'answeredAt' | 'text'>[],
): string =>
  answers
    .filter(({ text }) => text !== null)
    .reduce(
      (rest, answer) => rest.replace(`\n\n${answerInDetails(answer)}\n\n`, () => '\n\n'),
      `\n\n${details ?? ''}\n\n`,
    )
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const photosArrived = (photos: number) =>
  photos === 1
    ? 'Ein Foto ist angekommen. Du siehst es, sobald der Kunde alles abgeschickt hat.'
    : `${photos} Fotos sind angekommen. Du siehst sie, sobald der Kunde alles abgeschickt hat.`;

/** Where a case stands while something is still to be sent. */
export function openCaseWords({
  linkExpired,
  unsentPhotos,
  stage,
  sent,
}: Pick<PhotoCaseDetail, 'linkExpired' | 'unsentPhotos' | 'stage'> & { sent: unknown }): string {
  const arrived = unsentPhotos > 0 && photosArrived(unsentPhotos);
  if (linkExpired) return ['Der Link ist abgelaufen.', arrived].filter(Boolean).join(' ');
  if (arrived) return arrived;
  if (stage === 'gesendet') return 'Der Kunde hat den Link noch nicht geöffnet.';
  return sent
    ? 'Der Kunde hat den Link geöffnet, aber noch nichts geschickt.'
    : 'Der Kunde hat den Link geöffnet, aber noch kein Foto geschickt.';
}

/** Only the Anfrage number goes into the download name and HTTP header. */
export const casePdfName = (number: string | null): string =>
  `${number?.replace(/[^a-zA-Z0-9_-]/g, '-') || 'Anfrage'}.pdf`;
