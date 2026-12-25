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
