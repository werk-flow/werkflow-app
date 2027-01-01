import type { PhotoTopic } from '../../photo-cases/customer-form';
import { PHOTO_CASE_STAGES, type PhotoCaseStage } from '../../photo-cases/stages';

// The invented business the owner tests the photo link with (scripts/staging/photo-business.ts). The phone
// numbers come from the range the Bundesnetzagentur keeps free for films, and no place has the postcode.

export const OWNER_BUSINESS = {
  /** The fields of the document profile by their labels. */
  profile: {
    'Firma mit Rechtsform': 'Funkelrohr Haustechnik GmbH',
    'Straße und Hausnummer': 'Wolkenkesselweg 1',
    PLZ: '00042',
    Ort: 'Fantasiedorf',
    Telefon: '030 23125 000',
  },
  /** A customer without a case, to choose when a case becomes an Auftrag. */
  customer: 'Fina Fantasiekessel',
} as const;

type OwnerCase = {
  readonly name: string;
  readonly phone: string;
  /** Where the chart shows the case once it is prepared. */
  readonly stage: PhotoCaseStage;
};
/** The customer never opens this link. */
type UnopenedCase = OwnerCase & { readonly stage: 'gesendet' };
/** The customer opens the link and stops on its first page. */
type OpenedCase = OwnerCase & { readonly stage: 'geoeffnet' };
/** The customer adds photos and may send them. */
export type PhotographedCase = OwnerCase & {
  readonly stage: 'fotos' | 'geprueft' | 'bereit';
  readonly topic: PhotoTopic;
  /** One drawn picture per motif, in the page's order. The customer leaves out the motifs after them. */
  readonly pictures: readonly ('heizung' | 'bad' | 'tropfen')[];
  /** The check of the photos never answers, as when its provider is down. */
  readonly unchecked?: true;
  /** What the customer writes before sending. Without it the entry stays open. */
  readonly words?: string;
  /** What the office asks for after the entry. The customer adds a photo and does not send it. */
  readonly wanted?: string;
};

export const OWNER_CASES: readonly (UnopenedCase | OpenedCase | PhotographedCase)[] = [
  { name: 'Lilo Linkstern', phone: '030 23125 001', stage: 'gesendet' },
  { name: 'Edda Ablaufuhr', phone: '030 23125 006', stage: 'gesendet' },
  { name: 'Olli Offenwind', phone: '030 23125 002', stage: 'geoeffnet' },
  {
    name: 'Kiki Prüfblitz',
    phone: '030 23125 004',
    stage: 'geprueft',
    topic: 'heizung',
    pictures: ['heizung'],
  },
  {
    name: 'Ben Bereitmond',
    phone: '030 23125 005',
    stage: 'bereit',
    topic: 'wasser',
    pictures: ['tropfen', 'bad'],
    words: 'Am Rohr neben der Wanne tropft es seit heute früh.',
  },
  {
    name: 'Nela Nebelbild',
    phone: '030 23125 007',
    stage: 'bereit',
    topic: 'bad',
    pictures: ['bad'],
    unchecked: true,
    words: 'Die Wanne soll neu werden.',
  },
  {
    name: 'Pia Pixelrohr',
    phone: '030 23125 003',
    stage: 'fotos',
    topic: 'bad',
    pictures: ['bad'],
    words: 'Unter dem Waschbecken tropft es.',
    wanted: 'Bitte schicken Sie ein Foto vom Rohr unter dem Waschbecken.',
  },
];

/** The stages in the chart's order, each with how many of the cases stand there. */
export const ownerCaseCounts = (): { stage: PhotoCaseStage; count: number }[] =>
  PHOTO_CASE_STAGES.map((stage) => ({
    stage,
    count: OWNER_CASES.filter((prepared) => prepared.stage === stage).length,
  }));
