import type { TimeTransitionError } from './types';

// The next clock actions and their words, which the phone app shares.
export {
  clockJobLabel,
  deriveClockActions,
  describeActivity,
  isSameActivitySelection,
  selectClockHotKeys,
  selectionForPickedJob,
  type ClockAction,
  type ClockActionIcon,
  type ClockPickerMode,
} from '@werkflow/copy/clock-actions';

const TRANSITION_ERROR_MESSAGES: Partial<Record<TimeTransitionError, string>> = {
  time_transition_stale_version:
    'Der Stand hat sich geändert. Bitte prüfe die aktuelle Erfassung und versuche es erneut.',
  time_transition_working_other_org:
    'Bereits in anderer Organisation eingestempelt: Bitte beende dort zuerst die laufende Zeiterfassung.',
  on_approved_vacation:
    'Heute ist Urlaub genehmigt: Einstempeln ist deshalb nicht möglich. Falls du doch arbeitest, kann eine verantwortliche Person den Urlaub stornieren.',
  time_transition_break_mode_automatic: 'Pausen werden in dieser Organisation automatisch abgezogen.',
  time_transition_job_unavailable:
    'Dieser Auftrag ist geparkt oder abgeschlossen. Wähle einen anderen Auftrag.',
  period_closed:
    'Der Monat dieser Erfassung ist bereits abgeschlossen. Ein Admin muss die Periode zuerst wieder öffnen.',
};

export function getTransitionErrorMessage(error: TimeTransitionError, fallback: string): string {
  return TRANSITION_ERROR_MESSAGES[error] ?? fallback;
}
