import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import { TIME_STOPPED } from '@/clock-messages';
import type { LeavingQuestion, RunningQuestion, UnsavedQuestion } from '@/outbox/leaving';
import type { WorkKind } from '@/outbox/unsent-work';
import type { NoAnswer } from '@/session/auth';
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

const KEPT_WHILE: Record<LeavingWay, string> = {
  signOut: 'solange du abgemeldet bist',
  handOver: 'solange du abgemeldet bist',
  changeOrganization: 'solange du in einer anderen Organisation arbeitest',
};

/** What each kind of unsent work is called, and what the question before somebody leaves says of it. */
const WORK: Record<
  WorkKind,
  {
    name: string;
    /** It goes by itself once its person is back. A report that is still being written does not. */
    goesByItself: boolean;
    /** Where its person clears it once no send helps, and what the question says when nothing else waits. */
    stuck?: { open: string; alone: string };
  }
> = {
  time: { name: 'Zeiten', goesByItself: true, stuck: { open: 'die Uhr', alone: TIME_STOPPED } },
  reports: { name: 'Arbeitsnachweise', goesByItself: false },
  photos: { name: 'Fotos', goesByItself: false },
  material: {
    name: 'Materialbuchungen',
    goesByItself: true,
    stuck: {
      open: 'den Einsatz',
      alone: 'Auf diesem Gerät liegen noch Materialbuchungen, die nicht übertragen wurden.',
    },
  },
  outcomes: { name: 'Meldungen zu Einsätzen', goesByItself: false },
};
/** „Zeiten, Fotos und …“. The phone's JavaScript engine has no `Intl.ListFormat`. */
const namesOf = (kinds: readonly WorkKind[]): string =>
  kinds
    .map((kind) => WORK[kind].name)
    .join(', ')
    .replace(/, (?=[^,]*$)/, ' und ');

/** The question before somebody leaves unsent work behind. New words where more than time waits (werk-flow/werkflow-planning#703). */
export function leavingWords(way: LeavingWay, { work, outdated, tried }: LeavingQuestion): LeavingWords {
  const title = 'Noch nicht übertragen';
  if (!work)
    return {
      title,
      message: 'Wir konnten nicht prüfen, ob auf diesem Gerät noch etwas nicht übertragen ist.',
      propose: 'Erneut versuchen',
    };
  const here = work.filter((count) => count.here > 0);
  const named = here.length > 0 ? here : work;
  const what = namesOf(named.map(({ kind }) => kind));
  // An app that is too old changes no organization either.
  if (here.length === 0 && !outdated)
    return {
      title,
      message: `Auf diesem Gerät warten noch ${what} für eine andere Organisation. Wechsle dorthin, um sie zu senden.`,
      propose: null,
    };
  const stuck = here.flatMap(({ kind, sendable }) => {
    const { name, stuck: where } = WORK[kind];
    return sendable === 0 && where ? [{ name, ...where }] : [];
  });
  const [first] = stuck;
  if (first && named.length === 1)
    return {
      title,
      message: outdated ? first.alone : `${first.alone} Öffne ${first.open}, um sie zu klären.`,
      propose: null,
    };
  const helps = !outdated && here.some(({ sendable }) => sendable > 0);
  return {
    title,
    message: [
      tried && helps
        ? 'Noch nicht alles ist übertragen. Prüfe dein Netz und versuche es erneut.'
        : `Auf diesem Gerät warten noch ${what}, die das Büro nicht erreicht haben.`,
      named.every(({ kind }) => WORK[kind].goesByItself)
        ? SENT_LATER[way]
        : `Sie bleiben auf diesem Gerät gespeichert und werden nicht gesendet, ${KEPT_WHILE[way]}.`,
      ...(outdated
        ? ['Aktualisiere vorher die App.']
        : stuck.map(({ name, open }) => `Öffne ${open}, um die ${name} zu klären.`)),
    ].join(' '),
    propose: helps ? 'Jetzt senden' : null,
  };
}

// The screen of an app the server no longer answers. New words (werk-flow/werkflow-planning#701): the web updates itself.
export const UPDATE_TITLE = 'Bitte aktualisiere die App';
export const UPDATE_REASON =
  'Diese Version von WerkFlow wird nicht mehr unterstützt. Nach dem Update arbeitest du hier weiter. Was auf diesem Gerät gespeichert ist, bleibt erhalten.';
export const UPDATE_APP = 'App aktualisieren';
/** Where the store has no page of the app to open. */
export const UPDATE_HELP = 'Frag in deinem Büro, wie du die neue Version bekommst.';
/**
 * What waits on this phone, of anybody or of the person's other organization, so it names nobody. An app
 * that is too old sends nothing after a sign-in.
 */
export const unsentWorkNotice = (kinds: readonly WorkKind[], outdated: boolean): string =>
  `Auf diesem Gerät liegen noch nicht gesendete ${namesOf(kinds)}. ${
    outdated ? 'Sie bleiben auch nach dem Update gespeichert.' : 'Melde dich an, damit sie gesendet werden.'
  }`;
export const RECORD_ON_WEB = 'Bis dahin kannst du deine Zeiten im Browser erfassen.';

/** New words: what „Löschen und neu anfangen“ also costs. */
export const NEW_STORE_QUESTION = {
  title: 'Gespeichertes löschen?',
  message: `Noch nicht übertragene ${namesOf(['time', 'reports', 'photos', 'material', 'outcomes'])} gehen verloren, auch die anderer Personen. Wie viele es sind, kann das Gerät nicht mehr lesen.`,
};
