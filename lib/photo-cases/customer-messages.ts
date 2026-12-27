import { describeFailure } from '@werkflow/copy/action-messages';
import type { PhotoMotif } from './customer-motifs';
import type { PhotoFlaw } from './photo-check';

// Why the page behind a photo link refused or failed, in the words its customer reads.

const NO_CONNECTION = 'Prüfen Sie bitte Ihre Internetverbindung und versuchen Sie es noch einmal.';

export const ALREADY_SENT =
  'Ihre Angaben waren schon angekommen. Haben Sie seitdem etwas geändert? Dann rufen Sie bitte an.';

const REFUSALS: Readonly<Record<string, string>> = {
  photo_link_invalid: 'Dieser Link gilt nicht mehr. Ihr Betrieb gibt Ihnen gern einen neuen.',
  too_many_from_address:
    'Von Ihrem Anschluss kamen in einer Stunde zu viele Aufrufe. Bitte warten Sie eine Stunde oder rufen Sie an.',
  too_many_for_link:
    'Dieser Link wurde in einer Stunde 60-mal benutzt, mehr geht nicht. Bitte warten Sie eine Stunde oder rufen Sie an.',
  too_many_for_business:
    'Bei Ihrem Betrieb kamen in 24 Stunden zu viele Aufrufe an. Bitte rufen Sie dort an oder versuchen Sie es morgen.',
  photo_case_received: ALREADY_SENT,
  photo_missing:
    'Es wurde noch nichts gesendet, denn ein Foto ist nicht angekommen. Versuchen Sie es noch einmal oder entfernen Sie es.',
  invalid_input: 'Etwas an den Angaben passt nicht. Bitte sehen Sie sie noch einmal durch.',
};

export const describeOpenFailure = (code: string): string =>
  describeFailure(code, REFUSALS, `Die Seite konnte nicht geladen werden. ${NO_CONNECTION}`);

/** The privacy page misses only its business: every other line of it stands. */
export const describeBusinessFailure = (code: string): string =>
  describeFailure(code, REFUSALS, `Name und Anschrift konnten nicht geladen werden. ${NO_CONNECTION}`);

export const describeSendFailure = (code: string): string =>
  describeFailure(
    code,
    REFUSALS,
    `Ihre Angaben konnten nicht gesendet werden, sind aber noch da. ${NO_CONNECTION}`,
  );

export const describeCodeFailure = (code: string): string =>
  describeFailure(
    code,
    {
      ...REFUSALS,
      photo_link_invalid:
        'Dieser Code passt nicht. Bitte prüfen Sie ihn noch einmal. Er gilt 24 Stunden und nur einmal.',
    },
    `Der Code konnte nicht geprüft werden. ${NO_CONNECTION}`,
  );

/**
 * What gets the customer on after a photo failed: the same photo again, another one, or none. `limit` is `none` with
 * the offer to call, `unwanted` that the office took back what it had asked for.
 */
export type PhotoRemedy = 'retry' | 'another' | 'none' | 'limit' | 'unwanted';

const ANOTHER_PHOTO = 'bitte wählen Sie ein anderes.';
const WITHOUT_PHOTO = 'deshalb geht es jetzt nur ohne dieses Foto weiter.';
const PHOTO_REFUSALS: Readonly<Record<string, { remedy: PhotoRemedy; error: string }>> = {
  photo_unreadable: {
    remedy: 'another',
    error: `Ihr Telefon kann dieses Foto hier nicht öffnen, ${ANOTHER_PHOTO}`,
  },
  /** The page was dropped before the upload finished, and the picture went with it. */
  photo_interrupted: {
    remedy: 'another',
    error: `Dieses Foto ist nicht angekommen, ${ANOTHER_PHOTO}`,
  },
  photo_missing: {
    remedy: 'another',
    error: `Dieses Foto ist nicht mehr da, ${ANOTHER_PHOTO}`,
  },
  photo_refused: {
    remedy: 'another',
    error: `Dieses Foto ist nicht vollständig angekommen, ${ANOTHER_PHOTO}`,
  },
  photo_too_large: { remedy: 'another', error: `Dieses Foto ist größer als 6 MB, ${ANOTHER_PHOTO}` },
  photo_case_withdrawn: { remedy: 'unwanted', error: 'Dieses Foto wird nicht mehr gebraucht.' },
  too_many_photos_for_link: {
    remedy: 'limit',
    error: `Über diesen Link gab es in einer Stunde 30 Versuche, ${WITHOUT_PHOTO}`,
  },
  too_many_photos_for_case: {
    remedy: 'limit',
    error: `Zu Ihrem Anliegen gab es in 24 Stunden 60 Versuche, ${WITHOUT_PHOTO}`,
  },
  too_many_photos_for_business: {
    remedy: 'limit',
    error: `Bei Ihrem Betrieb gab es in 24 Stunden zu viele Versuche, ${WITHOUT_PHOTO}`,
  },
};

/** Why a photo failed and what helps. `again`: an earlier try of the same photo had failed too. */
export function photoFailure(code: string, again: boolean): { remedy: PhotoRemedy; error: string } {
  const refusal = REFUSALS[code];
  return (
    PHOTO_REFUSALS[code] ??
    (refusal
      ? { remedy: 'none', error: refusal }
      : {
          remedy: 'retry',
          error: again
            ? 'Das Foto kam wieder nicht an, Sie können aber ohne es weitergehen.'
            : 'Das Foto ist nicht angekommen, bitte versuchen Sie es noch einmal.',
        })
  );
}

const AGAIN = 'Geht es noch einmal';

/** Asks once for a better photo. A type plate that is not to be seen must not tempt anybody to open the device. */
export function askForBetterPhoto({ slot, wanted }: PhotoMotif, flaw: PhotoFlaw): string {
  switch (flaw) {
    case 'unscharf':
      return `Das Foto ist da, aber unscharf. ${AGAIN}, mit ruhiger Hand?`;
    case 'zu_dunkel':
      return `Das Foto ist da, aber zu dunkel. ${AGAIN}, mit mehr Licht?`;
    case 'spiegelt':
      return `Das Foto ist da, aber es spiegelt. ${AGAIN}, etwas von der Seite?`;
    case 'abgeschnitten':
      return `Das Foto ist da, aber etwas ist abgeschnitten. ${AGAIN}, mit mehr Abstand?`;
    case 'nicht_zu_sehen':
      return `Das Foto ist da, aber ${wanted} ist nicht zu sehen. ${
        slot === 'typenschild' ? 'Finden Sie es nicht, gehen Sie einfach weiter.' : `${AGAIN}?`
      }`;
  }
}

/** The same in the last step, for a customer who went on before the answer came. */
export function describePhotoFlaw({ title, wanted }: PhotoMotif, flaw: PhotoFlaw): string {
  if (flaw === 'nicht_zu_sehen')
    return `${wanted.charAt(0).toUpperCase()}${wanted.slice(1)} ist auf dem Foto nicht zu sehen.`;
  const words = {
    unscharf: 'ist unscharf',
    zu_dunkel: 'ist zu dunkel',
    spiegelt: 'spiegelt',
    abgeschnitten: 'ist abgeschnitten',
  }[flaw];
  return `Das Foto „${title}“ ${words}.`;
}
