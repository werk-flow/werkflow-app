import type { PhotoTopic } from './customer-form';

// Which photos the page behind a photo link asks for. No motif needs an open device, and none names a cause.

/** The long edge a photo is shrunk to on the phone: small print on a type plate stays readable. */
export const PHOTO_MAX_EDGE = 2560;
/** A photo of that size stays far below it; the database checks the same number. */
export const PHOTO_MAX_BYTES = 6 * 1024 * 1024;

type PhotoMotif = {
  slot: string;
  /** What the customer photographs, and how the office reads the photo's name. */
  title: string;
};

/** Two or three photos per topic, in the order the page asks for them. */
export const PHOTO_MOTIFS: Readonly<Record<PhotoTopic, readonly PhotoMotif[]>> = {
  heizung: [
    { slot: 'geraet', title: 'Ganzes Gerät' },
    { slot: 'typenschild', title: 'Typenschild' },
    { slot: 'anzeige', title: 'Anzeige oder nasse Stelle' },
  ],
  wasser: [
    { slot: 'stelle', title: 'Nasse Stelle' },
    { slot: 'umgebung', title: 'Umgebung' },
  ],
  bad: [
    { slot: 'raum', title: 'Ganzes Bad' },
    { slot: 'stelle', title: 'Betroffene Stelle' },
  ],
  anderes: [
    { slot: 'ueberblick', title: 'Überblick' },
    { slot: 'stelle', title: 'Betroffene Stelle' },
  ],
};
