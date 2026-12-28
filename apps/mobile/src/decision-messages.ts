import { CUSTOMER_DECISION_LABELS } from '@werkflow/copy/work-artifacts';
import { photoName } from '@/report-messages';
import type { DecisionRefusal } from '@/customer-decisions/delivery-store';
import type { CustomerAnswer } from '@/customer-decisions/rules';

export const DECISION = 'Kundenentscheidung';
export const WAITING_HERE = 'Die Kundenentscheidung wartet auf diesem Gerät.';
export const DECISION_STOPPED = 'Eine Kundenentscheidung wurde nicht übertragen.';
export const DECISION_LOST = `${DECISION_STOPPED} Du hast keinen Zugriff mehr auf diesen Auftrag.`;
const refusals: Record<DecisionRefusal, string> = {
  forbidden: DECISION_LOST,
  office_changed: DECISION_STOPPED,
  version_conflict: DECISION_STOPPED,
  idempotency_conflict: DECISION_STOPPED,
  invalid: DECISION_STOPPED,
  not_found: DECISION_STOPPED,
  refused: DECISION_STOPPED,
};
export function decisionStop({
  refusal,
  canResend,
}: {
  refusal: DecisionRefusal | null;
  canResend: boolean;
}) {
  return refusal ? refusals[refusal] : canResend ? DECISION_STOPPED : null;
}
export const RESEND_DECISION = 'Kundenentscheidung erneut senden';
export const RENEW_HINT = 'Nach sieben Tagen musst du die Kundenentscheidung selbst erneut senden.';
export const decisionLine = (answer: CustomerAnswer['decision'] | null) =>
  answer ? CUSTOMER_DECISION_LABELS[answer] : DECISION;
export const REOPEN = 'Entwurf ändern';
export const REOPEN_QUESTION = {
  title: 'Kundenentscheidung löschen?',
  message:
    'Du löschst die Kundenentscheidung und eine eventuell vorhandene Unterschrift. Für die neue Version ist eine neue Kundenentscheidung nötig.',
};
export const PHOTO_REPAIR =
  'Ein Foto fehlt oder wurde nicht angenommen. Ändere den Entwurf, entferne oder ersetze das Foto und öffne die Vorschau erneut.';

export const REVIEW = 'Unterschrift einholen';
export const WAIT_WRITES = 'Warte, bis alle Eingaben und Fotos gespeichert sind. Öffne dann die Vorschau.';
export const CHANGED =
  'Der Arbeitsnachweis oder die Anmeldung hat sich geändert. Prüfe den Entwurf und öffne die Vorschau erneut.';
export const blockedPhotoMessage = (position: number) =>
  `${photoName(position)} fehlt oder wurde nicht angenommen. Entferne oder ersetze es und öffne die Vorschau erneut.`;
export const UNSIGNED =
  'Wenn die Kundin oder der Kunde nichts sagen und nicht unterschreiben möchte, notiere das in der Zusammenfassung und speichere den Entwurf ohne Kundenentscheidung.';
// A field draft always creates the first revision. A discarded local preview has no server number.
export const VERSION = 'Version 1';
export const NAME = 'Name';
export const ROLE = 'Rolle/Funktion';
export const RELATION = 'Bezug zum Kunden';
export const CONTACT = 'Ansprechperson vor Ort';
export const CHOICE = 'Entscheidung';
export const PICK = 'Entscheidung wählen';
export const REASON = 'Begründung der Kundin oder des Kunden';
export const INVALID = {
  name: 'Bitte den Namen angeben.',
  shortName: 'Bitte einen Namen mit mindestens 2 Zeichen angeben.',
  relationship: 'Bitte den Bezug zum Kunden angeben.',
  decision: 'Bitte eine Entscheidung wählen.',
  reason: 'Bitte eine Begründung mit mindestens 3 Zeichen angeben.',
  field: 'Bitte diese Angabe prüfen.',
  form: 'Bitte die markierten Angaben prüfen.',
};
export const SIGN = 'Unterschrift starten';
export const WITHOUT = 'Ohne Unterschrift fortfahren';
export const NO_INK = 'Ohne Unterschrift';
export const DRAW = 'Unterschrift zeichnen';
export const EMPTY_PAD = 'Noch nicht unterschrieben';
export const SIGNED = 'Unterschrift erfasst';
export const CLEAR = 'Neu zeichnen';
export const TAKE = 'Übernehmen';
export const DRAW_FAILED =
  'Die Unterschrift konnte nicht übernommen werden. Bitte den Finger anheben und erneut versuchen.';
export const SAVE = 'Speichern';
export const RETRY_SAVE = 'Erneut speichern';
export const SAVE_FAILED =
  'Die Kundenentscheidung konnte nicht auf diesem Gerät gespeichert werden. Bitte erneut versuchen oder den Entwurf prüfen.';
export const REVIEW_CHANGED =
  'Der Arbeitsnachweis oder die Anmeldung hat sich geändert. Bitte das Gerät zurückgeben.';
export const BACK = 'Zurück zum Entwurf';
export const LEAVE = 'Ohne Aussage zurück zum Entwurf';
export const LEAVE_QUESTION = {
  title: 'Eingaben verwerfen?',
  message: 'Alle Eingaben zur Kundenentscheidung gehen verloren. Der Entwurf bleibt erhalten.',
};
export const RETURN_PHONE = 'Bitte das Gerät zurückgeben.';
export const FINISHED = 'Zurück zu den Arbeitsnachweisen';
