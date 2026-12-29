import { PHOTO_TOPICS, type PhotoTopic } from './customer-form';

// Which photos the page behind a photo link asks for. No motif needs an open device, and none names a cause.

/** The long edge a photo is shrunk to on the phone: small print on a type plate stays readable. */
export const PHOTO_MAX_EDGE = 2560;
/** A photo of that size stays far below it; the database checks the same number. */
export const PHOTO_MAX_BYTES = 6 * 1024 * 1024;

export type PhotoExample = 'weit' | 'nah' | 'schild' | 'anzeige';
export type PhotoMotif = {
  slot: string;
  /** What the customer photographs, and how the office reads the photo's name. */
  title: string;
  /** The wanted thing with its article, in „… ist nicht zu sehen“. */
  wanted: string;
  instruction: string;
  example: PhotoExample;
};

const WET_SPOT = 'So nah, dass die nasse Stelle gut zu sehen ist.';

/** Two or three photos per topic, in the order the page asks for them. */
export const PHOTO_MOTIFS: Readonly<Record<PhotoTopic, readonly PhotoMotif[]>> = {
  heizung: [
    {
      slot: 'geraet',
      title: 'Ganzes Gerät',
      wanted: 'das ganze Gerät',
      instruction: 'Gehen Sie so weit zurück, dass das ganze Gerät mit seinen Rohren zu sehen ist.',
      example: 'weit',
    },
    {
      slot: 'typenschild',
      title: 'Typenschild',
      wanted: 'das Typenschild',
      instruction:
        'Das Schild mit Hersteller und Nummern klebt oft außen am Gerät, unten oder an der Seite. Finden Sie es nicht, gehen Sie einfach weiter. Bitte öffnen Sie nichts.',
      example: 'schild',
    },
    {
      slot: 'anzeige',
      title: 'Anzeige oder nasse Stelle',
      wanted: 'die Anzeige oder die nasse Stelle',
      instruction: `Steht etwas auf der Anzeige? Dann bitte so nah, dass man es lesen kann. Tropft es? ${WET_SPOT}`,
      example: 'anzeige',
    },
  ],
  wasser: [
    {
      slot: 'stelle',
      title: 'Nasse Stelle',
      wanted: 'die nasse Stelle',
      instruction: WET_SPOT,
      example: 'nah',
    },
    {
      slot: 'umgebung',
      title: 'Umgebung',
      wanted: 'die Umgebung',
      instruction: 'Gehen Sie zwei Schritte zurück, damit zu sehen ist, wo die Stelle liegt.',
      example: 'weit',
    },
  ],
  bad: [
    {
      slot: 'raum',
      title: 'Ganzes Bad',
      wanted: 'das Bad',
      instruction: 'Am besten von der Tür aus, damit viel vom Raum zu sehen ist.',
      example: 'weit',
    },
    {
      slot: 'stelle',
      title: 'Betroffene Stelle',
      wanted: 'die betroffene Stelle',
      instruction: 'Das, worum es geht, aus der Nähe.',
      example: 'nah',
    },
  ],
  anderes: [
    {
      slot: 'ueberblick',
      title: 'Überblick',
      wanted: 'das Ganze',
      instruction: 'Gehen Sie so weit zurück, dass alles zu sehen ist.',
      example: 'weit',
    },
    {
      slot: 'stelle',
      title: 'Betroffene Stelle',
      wanted: 'die betroffene Stelle',
      instruction: 'Das, worum es geht, aus der Nähe.',
      example: 'nah',
    },
  ],
};

/** Every slot the page can show. A case holds at most one photo for each topic and slot. */
export const PHOTO_SLOTS: readonly string[] = [
  ...new Set(Object.values(PHOTO_MOTIFS).flatMap((motifs) => motifs.map(({ slot }) => slot))),
];

/** What stands in the place of a topic on a photo the office asked for later: it follows no motif. */
export const FURTHER_TOPIC = 'nachgereicht';
export const PHOTO_FILE_TOPICS = [...PHOTO_TOPICS, FURTHER_TOPIC] as const;
export type PhotoFileTopic = (typeof PHOTO_FILE_TOPICS)[number];
/** The places of the photos for one further request. */
export const FURTHER_SLOTS = ['eins', 'zwei', 'drei', 'vier', 'fuenf'] as const;

/** What the page asks for under a topic, by slot. */
export const slotsOf = (topic: PhotoFileTopic): readonly string[] =>
  topic === FURTHER_TOPIC ? FURTHER_SLOTS : PHOTO_MOTIFS[topic].map(({ slot }) => slot);
