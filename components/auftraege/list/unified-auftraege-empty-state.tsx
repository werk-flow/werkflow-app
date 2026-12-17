import type { ReactElement } from 'react';

import { EmptyState } from '@/components/ui/empty-state';

type UnifiedAuftraegeEmptyStateProps = {
  /** Set while a search or filter is active: an empty list then means "no match", not "nothing yet". */
  resetFilters: (() => void) | undefined;
  isArchive: boolean;
  isAdminOrManager: boolean;
  /** The office's create step as an outline button; a section that never starts empty has none. */
  createAction: ReactElement | undefined;
};

export function UnifiedAuftraegeEmptyState({
  resetFilters,
  isArchive,
  isAdminOrManager,
  createAction,
}: UnifiedAuftraegeEmptyStateProps) {
  if (resetFilters)
    return (
      <EmptyState
        title="Keine Einträge gefunden"
        reason="Zu Suche und Filtern passt kein Auftrag und kein Projekt."
        onReset={resetFilters}
      />
    );
  if (!isAdminOrManager)
    return (
      <EmptyState
        title={isArchive ? 'Noch keine archivierten Einträge' : 'Noch keine Einträge'}
        reason="Dir sind noch keine Aufträge zugewiesen."
        nextStep="Das Büro teilt dich ein; neue Aufträge erscheinen hier sofort."
      />
    );
  return isArchive ? (
    <EmptyState
      title="Noch keine archivierten Einträge"
      reason="Du hast noch keinen Auftrag und kein Projekt archiviert."
      nextStep="Abgeschlossene Arbeit archivierst du über ihr Aktionsmenü."
    />
  ) : (
    <EmptyState
      title="Noch keine Einträge"
      reason="Deine Organisation hat noch keinen Auftrag und kein Projekt."
      {...(createAction ? { action: createAction } : { nextStep: 'Aufträge legst du unter „Aufträge“ an.' })}
    />
  );
}
