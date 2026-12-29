import type { WorkKind, UnsentCount } from '@/outbox/unsent-work';
import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import {
  LOST_ACCESS,
  RETURN_TO_ORGANIZATION,
  RETURN_TO_SETTLE,
  TAP_NOT_SAVED,
  TIME_STOPPED,
} from '@/clock-messages';
import type { ClockState } from '@/clock/clock';
import type { LeavingQuestion, RunningQuestion, UnsavedQuestion } from '@/outbox/leaving';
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
export const START_NEW_STORE = 'Löschen und neu anfangen';

// Unsent time. „Noch nicht übertragen“, „Abbrechen“, „Jetzt senden“, the advice after a send that left something and
// the sentence before the next sign-in are the web's (components/shared/unsent-work-prompt.tsx,
// components/auth/unsent-work-landing-notice.tsx), „Endgültig löschen“ is from components/clock-unsent-events.tsx and
// „Erneut versuchen“ from app/offline/retry-button.tsx. The rest is new (werk-flow/werkflow-planning#700), also the
// „Trotzdem …“ buttons: on the phone, unsent time stays with its person instead of being discarded.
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
  signOut: 'wenn du dich hier wieder anmeldest',
  handOver: 'wenn du dich hier wieder anmeldest',
  changeOrganization: 'wenn du wieder in dieser Organisation arbeitest',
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
const SET_CLOCK_FIRST = 'Um sie zu speichern, stelle zuerst die Uhr deines Geräts auf automatisch.';
/** New words: the phone's store did not take the last tap, so it is lost once its person leaves. */
export function unsavedWords(way: LeavingWay, { canSave, organization }: UnsavedQuestion): LeavingWords {
  const lost = `Eine Zeit ist noch nicht auf diesem Gerät gespeichert. Sie geht verloren, ${LOST_WHEN[way]}.`;
  return {
    title: organization ? `Noch nicht gespeichert · ${organization}` : 'Noch nicht gespeichert',
    message: canSave ? lost : `${lost} ${SET_CLOCK_FIRST}`,
    propose: canSave ? 'Erneut versuchen' : null,
  };
}

const NOT_AT_OFFICE = 'Auf diesem Gerät warten noch Zeiten, die das Büro nicht erreicht haben.';

const CHANGE_AFTER_UPDATE =
  'Aktualisiere zuerst die App. Wechsle dann zur anderen Organisation und öffne die Uhr.';
const SETTLE_AFTER_UPDATE =
  'Aktualisiere zuerst die App. Öffne dann die Uhr und kläre die nicht erfassten Zeiten. Wechsle danach zur anderen Organisation und öffne auch dort die Uhr.';

/** The question before somebody leaves unsent time behind. */
function timeWords(
  way: LeavingWay,
  { counts, stopped, outdated, tried }: LeavingQuestion,
  multipleOrganizations: boolean,
): LeavingWords {
  const unknown = 'Vielleicht nicht alles übertragen';
  if (counts === 'unreadable') return { title: unknown, message: STORE_UNREADABLE, propose: null };
  if (!counts)
    return {
      title: unknown,
      message: 'Wir konnten nicht prüfen, ob auf diesem Gerät noch etwas nicht übertragen ist.',
      propose: 'Erneut versuchen',
    };
  const title = 'Noch nicht übertragen';
  if (counts.lostAccess) {
    const { here, elsewhere } = counts;
    if (!here && !elsewhere) return { title, message: LOST_ACCESS, propose: null };
    const rest = timeWords(
      way,
      { counts: { here, elsewhere }, stopped, outdated, tried },
      multipleOrganizations,
    );
    return { ...rest, message: `${rest.message} ${LOST_ACCESS}` };
  }
  const returnHere = multipleOrganizations && way !== 'changeOrganization';
  const whenSent = returnHere ? RETURN_TO_ORGANIZATION : SENT_LATER[way];
  const waiting = `${NOT_AT_OFFICE} Sie werden erst gesendet, ${whenSent}.`;
  // An app that is too old changes no organization, so the update comes first. Neither sentence promises a send:
  // the server may have refused what waits elsewhere, and only the clock there says so.
  const change = outdated ? CHANGE_AFTER_UPDATE : 'Wechsle dorthin und öffne die Uhr.';
  if (counts.here === 0)
    return {
      title,
      message: `Auf diesem Gerät warten noch Zeiten für eine andere Organisation. ${change}`,
      propose: null,
    };
  // Those stay behind also when everything of this organization goes out.
  const others = counts.elsewhere > 0 ? ' Auch für eine andere Organisation warten noch Zeiten.' : '';
  if (stopped && returnHere) {
    const update = outdated ? ' Aktualisiere zuerst die App.' : '';
    const next = others && `${others} Wechsle dorthin und öffne die Uhr.`;
    return { title, message: `${TIME_STOPPED}${update} ${RETURN_TO_SETTLE}${next}`, propose: null };
  }
  if (outdated && stopped)
    return {
      title,
      // The update alone sends nothing of what is stopped.
      message: others ? `${TIME_STOPPED}${others} ${SETTLE_AFTER_UPDATE}` : TIME_STOPPED,
      propose: null,
    };
  if (outdated)
    return {
      title,
      message: others ? `${waiting}${others} ${change}` : `${waiting} Aktualisiere vorher die App.`,
      propose: null,
    };
  const elsewhere = others && `${others} ${change}`;
  if (stopped)
    return {
      title,
      message: `${TIME_STOPPED} Öffne die Uhr, um sie zu klären.${elsewhere}`,
      propose: null,
    };
  return {
    title,
    message: tried
      ? `Einige Zeiten haben das Büro noch nicht erreicht. Prüfe dein Netz und versuche es erneut. Sonst werden sie erst gesendet, ${whenSent}.${elsewhere}`
      : `${waiting}${elsewhere}`,
    propose: 'Jetzt senden',
  };
}

// The screen of an app the server no longer answers. New words (werk-flow/werkflow-planning#701): the web updates itself.
export const UPDATE_TITLE = 'Bitte aktualisiere die App';
export const UPDATE_REASON =
  'Diese Version von WerkFlow wird nicht mehr unterstützt. Nach dem Update arbeitest du hier weiter. Was auf diesem Gerät gespeichert ist, bleibt erhalten.';
export const UPDATE_APP = 'App aktualisieren';
export const STORE_OPEN_FAILED =
  'Die Seite im Store hat sich nicht geöffnet. Versuche es erneut. Wenn es wieder nicht klappt, öffne den Store auf deinem Handy und suche nach WerkFlow.';
/** Where the store has no page of the app to open. */
export const UPDATE_HELP = 'Frag in deinem Büro, wie du die neue Version bekommst.';
/** Of anybody, or of the person's other organization, so it names nobody. */
const TIME_KEPT =
  'Auf diesem Gerät liegen noch nicht gesendete Zeiten. Sie bleiben auch nach dem Update gespeichert.';
/** Beside a tap that waits to be saved. `WRONG_CLOCK` would promise that the clock then takes taps again. */
export const tapNotSaved = (wrongClock: ClockState['wrongClock']): string =>
  wrongClock === 'refused'
    ? 'Deine Zeit ist noch nicht gespeichert. Stelle die Uhr deines Geräts auf automatisch. Tippe dann auf „Erneut versuchen“. Die ursprüngliche Uhrzeit bleibt erhalten.'
    : TAP_NOT_SAVED;
export const RECORD_ON_WEB = 'Bis dahin kannst du deine Zeiten im Browser erfassen.';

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
  decisions: { name: 'Kundenentscheidungen und Unterschriften', goesByItself: false },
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
const namesOf = (kinds?: readonly WorkKind[]): string =>
  (kinds ? kinds.map((kind) => WORK[kind]) : Object.values(WORK))
    .map(({ name }) => name)
    .join(', ')
    .replace(/, (?=[^,]*$)/, ' und ');

export function leavingWords(
  way: LeavingWay,
  question: LeavingQuestion,
  multipleOrganizations = false,
): LeavingWords {
  const { counts, work: other, outdated, tried, stopped } = question;
  if (!other?.length || !counts || counts === 'unreadable')
    return timeWords(way, question, multipleOrganizations);
  if (counts.lostAccess) {
    const { here, elsewhere } = counts;
    const rest = leavingWords(way, { ...question, counts: { here, elsewhere } }, multipleOrganizations);
    return { ...rest, message: `${rest.message} ${LOST_ACCESS}` };
  }
  const returnHere = multipleOrganizations && way !== 'changeOrganization';
  const title = 'Noch nicht übertragen';
  const work: UnsentCount[] =
    counts.here + counts.elsewhere > 0
      ? [{ ...counts, kind: 'time', sendable: stopped ? 0 : counts.here }, ...other]
      : other;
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
  if (first && work.length === 1 && !work[0]?.elsewhere)
    return {
      title,
      message: outdated ? first.alone : `${first.alone} Öffne ${first.open}, um sie zu klären.`,
      propose: null,
    };
  const helps = !outdated && here.some(({ sendable }) => sendable > 0);
  return {
    title,
    message: [
      ...(tried && helps ? ['Noch nicht alles ist übertragen. Prüfe dein Netz und versuche es erneut.'] : []),
      `Auf diesem Gerät warten noch ${what}, die das Büro nicht erreicht haben.`,
      stuck.length === 0 && named.every(({ kind }) => WORK[kind].goesByItself)
        ? `Sie werden erst gesendet, ${returnHere ? RETURN_TO_ORGANIZATION : SENT_LATER[way]}.`
        : `Sie bleiben auf diesem Gerät gespeichert und werden nicht gesendet, ${KEPT_WHILE[way]}.`,
      ...(here.length && work.some((row) => row.elsewhere > 0)
        ? [
            `Auch für eine andere Organisation warten noch ${namesOf(work.filter((row) => row.elsewhere > 0).map((row) => row.kind))}.`,
          ]
        : []),
      ...(outdated
        ? ['Aktualisiere vorher die App.']
        : stuck.map(({ name, open }) =>
            returnHere && name === WORK.time.name
              ? RETURN_TO_SETTLE
              : `Öffne ${open}, um die ${name} zu klären.`,
          )),
    ].join(' '),
    propose: helps ? 'Jetzt senden' : null,
  };
}

export function unsentWorkNotice(kinds: readonly WorkKind[], outdated: boolean): string {
  if (kinds.length === 1 && kinds[0] === 'time') return outdated ? TIME_KEPT : UNSENT_TIME_WAITS;
  return `Auf diesem Gerät liegen noch nicht gesendete ${namesOf(kinds)}. ${outdated ? 'Sie bleiben auch nach dem Update gespeichert.' : 'Melde dich an, um sie zu prüfen.'}`;
}

const ALL_WORK = namesOf();
const NOT_READABLE = 'Was auf diesem Gerät gespeichert ist, kann nicht mehr gelesen werden.';
/** The notice and the question before a sign-out (werk-flow/werkflow-planning#700). */
export const STORE_UNREADABLE = `${NOT_READABLE} ${ALL_WORK}, die noch nicht übertragen sind, können verloren gehen.`;

/** New words: what „Löschen und neu anfangen“ also costs. */
export const NEW_STORE_QUESTION = {
  title: 'Gespeichertes löschen?',
  message: `Noch nicht übertragene ${ALL_WORK} gehen verloren, auch die anderer Personen. Wie viele es sind, kann das Gerät nicht mehr lesen.`,
};
