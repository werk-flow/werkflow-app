import { logError } from '@/lib/logging';

/** The code a screen has a sentence for; any other failure is logged under the label. */
export function mapWorkError(label: string, error: { message: string } | null): string {
  const known = knownWorkError(error);
  if (known) return known;
  logError(label, error);
  return 'work_action_failed';
}

/** The refusal the database named, or undefined for any other failure. */
export function knownWorkError(error: { message: string } | null): string | undefined {
  const known = [
    'work_transition_stale_version',
    'work_transition_not_allowed',
    'work_transition_not_authorized',
    'work_transition_reason_required',
    'work_transition_start_blocked',
    'work_transition_completion_blocked',
    'work_transition_handover_requires_override',
    'work_blocker_stale_version',
    'work_blocker_not_authorized',
    'work_blocker_invalid_input',
    'work_dependency_stale_version',
    'work_dependency_cycle',
    'work_dependency_self',
    'work_dependency_not_authorized',
    'work_dependency_approval_not_found',
    'work_dependency_approval_action_invalid',
    'work_dependency_approval_target_mismatch',
    'instruction_predecessor_incomplete',
    'instruction_item_stale_version',
    'work_with_history_cannot_be_deleted',
  ];
  return known.find((code) => error?.message.includes(code));
}
