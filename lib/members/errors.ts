import type { ActionFailure } from '@/lib/action-result';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { StrandedResponsibilityFailure } from '@/lib/members/actions';
import { RESPONSIBILITY_LABELS, type OrganizationResponsibility } from '@/lib/responsibilities/types';

/** Member-management sentences; shared codes come from `describeFailure`. */
const MEMBER_ACTION_ERROR_MESSAGES: Record<string, string> = {
  cannot_remove_self: 'Du kannst dich nicht selbst entfernen.',
  cannot_remove_admin: 'Der Organisationsadmin kann nicht entfernt werden.',
  cannot_change_admin_role: 'Die Rolle des Organisationsadmins kann nicht geändert werden.',
  cannot_change_own_role: 'Du kannst deine eigene Rolle nicht ändern.',
  insufficient_permissions: 'Du darfst dieses Mitglied nicht verwalten.',
  delete_failed: 'Das Mitglied konnte nicht entfernt werden.',
  has_time_history:
    'Für dieses Mitglied wurde bereits Arbeitszeit erfasst. Es kann nicht entfernt werden; beende stattdessen das Beschäftigungsverhältnis über die Personalakte.',
  exit_before_entry:
    'Das Eintrittsdatum dieses Mitglieds liegt in der Zukunft. Passe es in der Personalakte an, bevor du das Mitglied entfernst.',
  update_failed: 'Die Rolle konnte nicht geändert werden.',
  member_changed: 'Die Rolle wurde inzwischen geändert. Lade die Seite neu und prüfe sie.',
};

const MEMBER_ACTION_FALLBACK = 'Die Änderung konnte nicht gespeichert werden.';

function responsibilityRemovalMessage(responsibilities: OrganizationResponsibility[]): string {
  const [onlyResponsibility] = responsibilities;
  if (responsibilities.length === 1 && onlyResponsibility !== undefined) {
    return `Vor dem Entfernen muss die Verantwortung für ${RESPONSIBILITY_LABELS[onlyResponsibility]} neu zugewiesen oder auf den Standard zurückgestellt werden.`;
  }
  const labels = responsibilities.map((responsibility) => RESPONSIBILITY_LABELS[responsibility]).join(', ');
  return `Vor dem Entfernen müssen diese Verantwortlichkeiten neu zugewiesen oder auf den Standard zurückgestellt werden: ${labels}.`;
}

/** The sentence for a failed role change or removal; null is a call that never answered. */
export function getMemberActionErrorMessage(
  failure: ActionFailure | StrandedResponsibilityFailure | null,
): string {
  if (failure === null) return MEMBER_ACTION_FALLBACK;
  if ('responsibilities' in failure) return responsibilityRemovalMessage(failure.responsibilities);
  return describeFailure(failure.error, MEMBER_ACTION_ERROR_MESSAGES, MEMBER_ACTION_FALLBACK);
}

export function getResponsibilityRemovalBlockMessage(
  responsibilities: OrganizationResponsibility[],
): string | null {
  if (responsibilities.length === 0) return null;
  return responsibilityRemovalMessage(responsibilities);
}
