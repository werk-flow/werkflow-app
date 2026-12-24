import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import { TIME_STOPPED } from '@/clock-messages';
import type { LeavingQuestion, RunningQuestion, UnsavedQuestion } from '@/outbox/leaving';
import type { UnsentCounts } from '@/outbox/outbox-store';
import type { NoAnswer } from '@/session/auth';
import type { UnsentReports } from '@/reports/report-store';
import type { EndReason, SignInFailure } from '@/session/session';

// The German sentences of the sign-in, the connection and the person's organization. They are the web's,
// word for word: the sign-in's from app/(auth)/login/, the sign-out's from hooks/use-sign-out.ts, „Gerade
// kein Netz“ from app/offline/page.tsx, the failed choice from components/organization/organization-context.tsx. The
// choice without signal has no counterpart there.

export const EMAIL_INVALID = 'Bitte gib eine gültige E-Mail-Adresse ein.';
export const PASSWORD_MISSING = 'Bitte gib dein Passwort ein.';

const TRY_AGAIN = 'Anmeldung fehlgeschlagen. Bitte versuche es erneut.';
export const SIGN_IN_FAILURES: Record<SignInFailure, string> = {
  wrong_credentials: 'Anmeldung fehlgeschlagen. Bitte überprüfe deine Zugangsdaten.',
  unconfirmed_email: 'E-Mail nicht verifiziert. Bitte überprüfe dein Postfach oder versuche es erneut.',
  offline: TRY_AGAIN,
  failed: TRY_AGAIN,
};

/** Why the app closed by itself. */
export const END_REASONS: Record<EndReason, string> = {
  expired: SHARED_FAILURE_MESSAGES.not_authenticated,
  forbidden: SHARED_FAILURE_MESSAGES.not_a_member,
};

/** The phone could not delete the ended session. */
export const WIPE_FAILED =
  'Die Abmeldung konnte nicht vollständig abgeschlossen werden. Bitte versuche es erneut.';

/** What the app says while the server's answer is missing. */
export const NO_ANSWER: Record<NoAnswer, string> = {
  offline: 'Gerade kein Netz',
  failed: SHARED_FAILURE_MESSAGES.load_failed,
};

/** Why the person is still in the organization they were in. */
export const CHOICE_FAILURES: Record<NoAnswer, string> = {
  offline: 'Gerade kein Netz. Wähle die Organisation erneut, sobald du wieder Empfang hast.',
  failed: 'Die Organisation konnte nicht gewechselt werden. Bitte versuche es erneut.',
};

// „Heute“. The web's words are from components/dashboard/worker-start-sections.tsx and
// components/auftraege/work-pack/today-refresh-on-start.tsx.
export const DAY_TITLE = 'Deine Einsätze heute';
export const DAY_LOADING = 'Wird geladen…';
export const DAY_NOT_STORED = 'Deine Einsätze von heute sind auf diesem Gerät nicht für offline gespeichert.';
/** What stands in place of the day when neither the phone nor the server has it. */
export const NO_DAY: Record<NoAnswer, string> = {
  offline: 'Du bist offline, und dein Gerät hat den heutigen Tag noch nicht gespeichert.',
  failed: 'Deine Einsätze von heute konnten noch nicht auf dein Gerät geladen werden.',
};
/** New words (werk-flow/werkflow-planning#700): the web has no store that a person starts anew. */
export const STORE_UNREADABLE =
  'Was auf diesem Gerät gespeichert ist, kann nicht mehr gelesen werden. Mit „Löschen und neu anfangen“ löschst du es endgültig.';
export const START_NEW_STORE = 'Löschen und neu anfangen';

// Unsent time. „Noch nicht übertragen“, the buttons, the sentence after a send that left something and the one
// before the next sign-in are the web's (components/shared/unsent-work-prompt.tsx, components/auth/unsent-work-landing-notice.tsx).
// The rest is new (werk-flow/werkflow-planning#700): on the phone, unsent time stays with its person instead of
// being discarded.
export const CANCEL = 'Abbrechen';
export const DELETE_FOR_GOOD = 'Endgültig löschen';
const UNSENT_TIME_WAITS =
  'Auf diesem Gerät liegen noch nicht gesendete Zeiten. Melde dich an, damit sie gesendet werden.';

export type LeavingWay = 'signOut' | 'handOver' | 'changeOrganization';
export const LEAVE_ANYWAY: Record<LeavingWay, string> = {
  signOut: 'Trotzdem abmelden',
  handOver: 'Trotzdem übergeben',
  changeOrganization: 'Trotzdem wechseln',
};
const SENT_LATER: Record<LeavingWay, string> = {
  signOut: 'Sie werden erst gesendet, wenn du dich hier wieder anmeldest.',
  handOver: 'Sie werden erst gesendet, wenn du dich hier wieder anmeldest.',
  changeOrganization: 'Sie werden erst gesendet, wenn du wieder in dieser Organisation arbeitest.',
};

/** A question before somebody leaves. `propose` is the step that settles it, or null where none can help. */
export type LeavingWords = { title: string; message: string; propose: string | null };

/** New words but the button and the failure: the web ends the clock with the session, the phone asks. */
export function runningWords({ canEnd, failed }: RunningQuestion): LeavingWords {
  return {
    title: 'Deine Zeiterfassung läuft noch',
    message:
      failed && canEnd
        ? 'Die Erfassung konnte nicht beendet werden. Bitte versuche es erneut.'
        : 'Sie läuft nach der Abmeldung weiter, bis du sie beendest.',
    propose: canEnd ? 'Erfassung beenden' : null,
  };
}

const LOST_WHEN: Record<LeavingWay, string> = {
  signOut: 'wenn du dich jetzt abmeldest',
  handOver: 'wenn du das Gerät jetzt übergibst',
  changeOrganization: 'wenn du jetzt die Organisation wechselst',
};
/** New words: the phone's store did not take the last tap, so it is lost once its person leaves. */
export function unsavedWords(way: LeavingWay, { canSave }: UnsavedQuestion): LeavingWords {
  const lost = `Eine Zeit ist noch nicht auf diesem Gerät gespeichert. Sie geht verloren, ${LOST_WHEN[way]}.`;
  return {
    title: 'Noch nicht gespeichert',
    message: canSave
      ? lost
      : `${lost} Um sie zu speichern, stelle zuerst die Uhr deines Geräts auf automatisch.`,
    propose: canSave ? 'Erneut versuchen' : null,
  };
}

const notAtOffice = (what: string): string =>
  `Auf diesem Gerät warten noch ${what}, die das Büro nicht erreicht haben.`;
const NOT_AT_OFFICE = notAtOffice('Zeiten');
const NOT_ALL_SENT = 'Noch nicht alles ist übertragen. Prüfe dein Netz und versuche es erneut.';
const SEND_NOW = 'Jetzt senden';

const KEPT_WHILE: Record<LeavingWay, string> = {
  signOut: 'solange du abgemeldet bist',
  handOver: 'solange du abgemeldet bist',
  changeOrganization: 'solange du in einer anderen Organisation arbeitest',
};
/**
 * The same question once Arbeitsnachweise wait, with time or without. New words
 * (werk-flow/werkflow-planning#703): one that is still being written goes only when its person saves it.
 */
function workWords(
  way: LeavingWay,
  {
    counts,
    reports,
    stopped,
    outdated,
    tried,
  }: LeavingQuestion & { counts: UnsentCounts; reports: UnsentReports },
): Omit<LeavingWords, 'title'> {
  const here = counts.here + reports.here > 0;
  const [times, written] = here ? [counts.here, reports.here] : [counts.elsewhere, reports.elsewhere];
  const what = [times && 'Zeiten', written && 'Arbeitsnachweise', written && reports.photos && 'Fotos']
    .filter((word) => typeof word === 'string')
    .join(', ')
    .replace(/, (?=[^,]*$)/, ' und ');
  if (!here)
    return {
      message: `Auf diesem Gerät warten noch ${what} für eine andere Organisation. Wechsle dorthin, um sie zu senden.`,
      propose: null,
    };
  const helps = !outdated && ((times > 0 && !stopped) || reports.sendable > 0);
  return {
    message: [
      tried && helps ? NOT_ALL_SENT : notAtOffice(what),
      `Sie bleiben auf diesem Gerät gespeichert und werden nicht gesendet, ${KEPT_WHILE[way]}.`,
      stopped && !outdated && 'Öffne die Uhr, um die Zeiten zu klären.',
      outdated && 'Aktualisiere vorher die App.',
    ]
      .filter(Boolean)
      .join(' '),
    propose: helps ? SEND_NOW : null,
  };
}

/** The question before somebody leaves unsent time behind. */
export function leavingWords(
  way: LeavingWay,
  { counts, reports, stopped, outdated, tried }: LeavingQuestion,
): LeavingWords {
  const title = 'Noch nicht übertragen';
  if (counts && reports) return { title, ...workWords(way, { counts, reports, stopped, outdated, tried }) };
  if (!counts)
    return {
      title,
      message: 'Wir konnten nicht prüfen, ob auf diesem Gerät noch etwas nicht übertragen ist.',
      propose: 'Erneut versuchen',
    };
  if (outdated)
    return {
      title,
      // New words, the last sentence.
      message: stopped ? TIME_STOPPED : `${NOT_AT_OFFICE} ${SENT_LATER[way]} Aktualisiere vorher die App.`,
      propose: null,
    };
  if (stopped) return { title, message: `${TIME_STOPPED} Öffne die Uhr, um sie zu klären.`, propose: null };
  if (counts.here === 0)
    return {
      title,
      message:
        'Auf diesem Gerät warten noch Zeiten für eine andere Organisation. Wechsle dorthin, um sie zu senden.',
      propose: null,
    };
  const waiting = tried ? NOT_ALL_SENT : NOT_AT_OFFICE;
  return { title, message: `${waiting} ${SENT_LATER[way]}`, propose: SEND_NOW };
}

// The screen of an app the server no longer answers. New words (werk-flow/werkflow-planning#701): the web updates itself.
export const UPDATE_TITLE = 'Bitte aktualisiere die App';
export const UPDATE_REASON =
  'Diese Version von WerkFlow wird nicht mehr unterstützt. Nach dem Update arbeitest du hier weiter. Was auf diesem Gerät gespeichert ist, bleibt erhalten.';
export const UPDATE_APP = 'App aktualisieren';
/** Where the store has no page of the app to open. */
export const UPDATE_HELP = 'Frag in deinem Büro, wie du die neue Version bekommst.';
/** Of anybody, or of the person's other organization, so it names nobody. */
export const TIME_KEPT =
  'Auf diesem Gerät liegen noch nicht gesendete Zeiten. Sie bleiben auch nach dem Update gespeichert.';
/** Before the next sign-in, which sends nothing from an app that is too old. */
export const unsentTimeNotice = (outdated: boolean): string => (outdated ? TIME_KEPT : UNSENT_TIME_WAITS);
export const RECORD_ON_WEB = 'Bis dahin kannst du deine Zeiten im Browser erfassen.';

/** New words: what „Löschen und neu anfangen“ also costs. */
export const NEW_STORE_QUESTION = {
  title: 'Gespeichertes löschen?',
  message:
    'Noch nicht übertragene Zeiten, Arbeitsnachweise und Fotos gehen verloren, auch die anderer Personen. Wie viele es sind, kann das Gerät nicht mehr lesen.',
};
