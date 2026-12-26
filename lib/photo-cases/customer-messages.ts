import { describeFailure } from '@werkflow/copy/action-messages';

// Why the page behind a photo link refused or failed, in the words its customer reads.

const NO_CONNECTION = 'Prüfen Sie bitte Ihre Internetverbindung und versuchen Sie es noch einmal.';

const REFUSALS: Readonly<Record<string, string>> = {
  photo_link_invalid: 'Dieser Link gilt nicht mehr. Ihr Betrieb gibt Ihnen gern einen neuen.',
  too_many_from_address:
    'Von Ihrem Anschluss kamen in einer Stunde zu viele Aufrufe. Bitte warten Sie eine Stunde oder rufen Sie an.',
  too_many_for_link:
    'Dieser Link wurde in einer Stunde 60-mal benutzt, mehr geht nicht. Bitte warten Sie eine Stunde oder rufen Sie an.',
  too_many_for_business:
    'Bei Ihrem Betrieb kamen in 24 Stunden zu viele Aufrufe an. Bitte rufen Sie dort an oder versuchen Sie es morgen.',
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
