// The words of the reset and code pages that their loading pages hold as well, so both wrap alike.

export const RESET_TITLE = 'Neues Passwort festlegen';
export const RESET_CONFIRM_LEAD =
  'Du hast den Link aus der E-Mail zum Zurücksetzen deines Passworts geöffnet. Bestätige, dass du jetzt ein neues Passwort festlegen willst. Hast du das nicht angefordert, schließ diese Seite einfach.';
export const RESET_CONFIRM_ACTION = 'Weiter zum neuen Passwort';

export const resetLead = (address: string | undefined): string =>
  address
    ? `Gib das neue Passwort für das Konto ${address} ein.`
    : 'Gib dein neues Passwort ein, um den Zurücksetzungsvorgang abzuschließen.';

export const CODE_TITLE = 'Verifizierungscode eingeben';
export const CODE_LABEL = 'Verifizierungscode';
export const CODE_HELP = 'Bitte gib den sechsstelligen Code ein, um dein Konto zu bestätigen.';
export const CODE_ACTION = 'Code bestätigen';
export const CODE_RESEND_QUESTION = 'Code nicht erhalten?';
export const codeLead = (address: string): string =>
  `Wir haben einen sechsstelligen Code an ${address} gesendet.`;
export const codeResendWait = (seconds: number): string => `Erneut senden in ${seconds}\u202Fs`;
