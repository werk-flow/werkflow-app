import type { ClientRequest } from '@/lib/requests/types';
import type { PhotoTopic } from './customer-form';
import { PHOTO_MOTIFS } from './customer-motifs';
import type { PhotoCaseListEntry } from './list-page';
import type { PhotoReadability } from './photo-check';
import type { PhotoCaseStage } from './stages';

/** A photo the customer sent: a document of the Anfrage. */
export type CasePhoto = {
  documentId: string;
  title: string;
  /** What the check says about the photo, in the words the office reads. */
  check: string;
  /** The office moved the photo to the trash or replaced it, so the page shows no picture. */
  gone: 'trash' | 'replaced' | null;
  /** Where the browser loads the original for a short time; null when that address could not be made. */
  url: string | null;
};

/** What the customer sent, and the Anfrage it became. */
export type SentPhotoCase = {
  topic: string;
  photos: CasePhoto[];
  /** At least one hint under a photo comes from the KI. */
  checked: boolean;
  /** The motifs the customer sent no photo of. */
  missingMotifs: string[];
  request: ClientRequest;
  /** The customer in „Kunden“ the Anfrage was matched to. */
  client: { id: string; name: string } | null;
  siteAddress: string | null;
  /** The work the Anfrage became or was added to. */
  work: { label: string; href: string } | null;
  /** The refusal that keeps the case from being deleted, a key of `PHOTO_CASE_REFUSALS`. */
  deletionBlocker: string | null;
};

/** One customer's case. Before it is sent, nothing of its content is here: only the stage and how many photos came. */
export type PhotoCaseDetail = PhotoCaseListEntry & {
  stage: PhotoCaseStage;
  /** Every link of the case ran out, so the customer can open none. */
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

/** The titles of the topic's motifs without a photo, in the order the customer was asked. */
export const missingMotifs = (topic: PhotoTopic, slots: readonly string[]): string[] =>
  PHOTO_MOTIFS[topic].filter(({ slot }) => !slots.includes(slot)).map(({ title }) => title);

const photosArrived = (photos: number) =>
  photos === 1
    ? 'Ein Foto ist angekommen. Du siehst es, sobald der Kunde alles abgeschickt hat.'
    : `${photos} Fotos sind angekommen. Du siehst sie, sobald der Kunde alles abgeschickt hat.`;

/** Where a case stands that the customer has not sent. */
export function openCaseWords({
  linkExpired,
  unsentPhotos,
  stage,
}: Pick<PhotoCaseDetail, 'linkExpired' | 'unsentPhotos' | 'stage'>): string {
  const arrived = unsentPhotos > 0 && photosArrived(unsentPhotos);
  if (linkExpired) return ['Der Link ist abgelaufen.', arrived].filter(Boolean).join(' ');
  if (arrived) return arrived;
  return stage === 'gesendet'
    ? 'Der Kunde hat den Link noch nicht geöffnet.'
    : 'Der Kunde hat den Link geöffnet, aber noch kein Foto geschickt.';
}
