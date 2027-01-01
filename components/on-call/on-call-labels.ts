import type { ShiftPhase } from '@/lib/on-call/rules';
import type { OnCallHistoryKind, OnCallMember } from '@/lib/on-call/types';
import { formatBerlin } from '@/lib/utils';

// The German words of Bereitschaft, shared by the office list, its dialogs
// and the dashboard card.

/** The sentence of each refusal of the on-call writes. */
export const ON_CALL_FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  on_call_shift_changed:
    'Jemand hat diese Bereitschaft gerade geändert. Schließe den Dialog und versuche es mit dem neuen Stand erneut.',
  on_call_shift_over: 'Diese Bereitschaft ist schon vorbei oder abgesagt.',
  on_call_shift_started: 'Die Bereitschaft läuft schon, deshalb bleibt der Beginn, wie er war.',
  on_call_shift_not_running: 'Übergeben kannst du nur eine Bereitschaft, die gerade läuft.',
  on_call_shift_invalid_range: 'Das Ende muss nach dem Beginn liegen, höchstens 31 Tage später.',
  on_call_shift_in_past: 'Das Ende liegt schon in der Vergangenheit.',
  on_call_member_required: 'Bitte wähle mindestens eine Person.',
  on_call_member_invalid: 'Eine gewählte Person gehört nicht mehr zum Team.',
  on_call_shift_not_found: 'Diese Bereitschaft gibt es nicht mehr.',
  on_call_shift_exists: 'Diese Bereitschaft gibt es schon. Schließe den Dialog und versuche es erneut.',
};

/** The search of the week, which its loading view reserves. */
export const ON_CALL_SEARCH = { label: 'Suchen', placeholder: 'Name oder Bereich …' };

export const PHASE_LABELS: Readonly<Record<ShiftPhase, string>> = {
  running: 'Läuft',
  planned: 'Geplant',
  over: 'Vorbei',
  cancelled: 'Abgesagt',
};

export const HISTORY_KIND_LABELS: Readonly<Record<OnCallHistoryKind, string>> = {
  planned: 'Geplant',
  changed: 'Geändert',
  ended: 'Beendet',
  cancelled: 'Abgesagt',
  handed_over: 'Übergeben',
  taken_over: 'Übernommen',
};

/** „Fr., 20.11.2026, 16:00 – Mo., 23.11.2026, 07:00“. */
export function shiftSpanLabel(shift: { startsAt: string; endsAt: string }): string {
  return shiftSpanParts(shift).join(' – ');
}

export function shiftSpanParts(shift: { startsAt: string; endsAt: string }): [string, string] {
  return [formatBerlin(shift.startsAt, 'weekdayDateTime'), formatBerlin(shift.endsAt, 'weekdayDateTime')];
}

export function memberNames(members: readonly OnCallMember[]): string {
  return members.map((member) => member.name).join(', ');
}
