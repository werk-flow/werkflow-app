import { describeFailure } from '@werkflow/copy/action-messages';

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
  invalid_input: 'Etwas an den Angaben passt nicht. Bitte sehen Sie sie noch einmal durch.',
};

export const describeOpenFailure = (code: string): string =>
  describeFailure(code, REFUSALS, `Die Seite konnte nicht geladen werden. ${NO_CONNECTION}`);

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
 * the offer to call.
 */
export type PhotoRemedy = 'retry' | 'another' | 'none' | 'limit';

const ANOTHER_PHOTO = 'bitte wählen Sie ein anderes.';
const WITHOUT_PHOTO = 'deshalb geht es jetzt nur ohne dieses Foto weiter.';
const PHOTO_REFUSALS: Readonly<Record<string, { remedy: PhotoRemedy; error: string }>> = {
  photo_unreadable: {
    remedy: 'another',
    error: `Ihr Telefon kann dieses Foto hier nicht öffnen, ${ANOTHER_PHOTO}`,
  },
  photo_refused: {
    remedy: 'another',
    error: `Dieses Foto ist nicht vollständig angekommen, ${ANOTHER_PHOTO}`,
  },
  photo_too_large: { remedy: 'another', error: `Dieses Foto ist größer als 6 MB, ${ANOTHER_PHOTO}` },
  too_many_photos_for_link: {
    remedy: 'limit',
    error: `Über diesen Link kamen in einer Stunde 30 Fotos, ${WITHOUT_PHOTO}`,
  },
  too_many_photos_for_case: {
    remedy: 'limit',
    error: `Zu Ihrem Anliegen kamen in 24 Stunden 60 Fotos, ${WITHOUT_PHOTO}`,
  },
  too_many_photos_for_business: {
    remedy: 'limit',
    error: `Bei Ihrem Betrieb kamen in 24 Stunden zu viele Fotos an, ${WITHOUT_PHOTO}`,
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
          // Both take the same number of lines, so no button below them moves.
          error: again
            ? 'Die Verbindung fehlt noch, gehen Sie gern ohne dieses Foto weiter.'
            : 'Das Foto kam nicht an und folgt, sobald Sie wieder Internet haben.',
        })
  );
}

export const describePhotoRemovalFailure = (code: string): string =>
  describeFailure(code, REFUSALS, `Das Foto konnte nicht entfernt werden. ${NO_CONNECTION}`);
