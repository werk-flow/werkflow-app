import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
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
export function dayCount(visits: number): string {
  if (visits === 0) return 'Heute ist nichts für dich geplant.';
  return visits === 1 ? '1 Einsatz' : `${visits} Einsätze`;
}
/** New words (werk-flow/werkflow-planning#700): the web has no store that a person starts anew. */
export const STORE_UNREADABLE =
  'Was auf diesem Gerät gespeichert ist, kann nicht mehr gelesen werden. Mit „Löschen und neu anfangen“ löschst du es endgültig.';
export const START_NEW_STORE = 'Löschen und neu anfangen';
