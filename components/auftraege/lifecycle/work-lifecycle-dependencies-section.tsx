'use client';

import { NO_DEPENDENCIES, pointHeader } from './work-lifecycle-empty';
import { Plus, Unlink } from 'lucide-react';

import { SectionTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { InlinePending } from '@/components/ui/inline-pending';
import {
  WORK_DEPENDENCY_EFFECT_LABELS,
  type WorkDependency,
  type WorkLifecycleSnapshot,
} from '@/lib/work-lifecycle/types';
import type { WorkLifecycleDialogOpener } from './work-lifecycle-dialog-state';

type WorkLifecycleDependenciesSectionProps = {
  record?: boolean;
  snapshot: WorkLifecycleSnapshot;
  isManager: boolean;
  rowBusy: { isBusy: (id: string) => boolean };
  openDialog: WorkLifecycleDialogOpener;
};

/** Link an approval, mark a declared condition met or open, or remove the dependency. */
function DependencyRowActions({
  dependency,
  rowBusy,
  openDialog,
}: {
  dependency: WorkDependency;
  rowBusy: WorkLifecycleDependenciesSectionProps['rowBusy'];
  openDialog: WorkLifecycleDependenciesSectionProps['openDialog'];
}) {
  return (
    <div className="flex items-center gap-1">
      <InlinePending active={rowBusy.isBusy(dependency.id)} label="Voraussetzung wird aktualisiert" />
      {dependency.declared_kind === 'approval' &&
      !dependency.artifact_approval_action_id &&
      !dependency.is_satisfied ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={rowBusy.isBusy(dependency.id)}
          {...openDialog({ type: 'artifact-approval-dependency', dependency })}
        >
          Freigabe verknüpfen
        </Button>
      ) : (
        dependency.declared_kind && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={rowBusy.isBusy(dependency.id)}
            {...openDialog({
              type: 'dependency-state',
              dependency,
              state: dependency.is_satisfied ? 'open' : 'satisfied',
            })}
          >
            {dependency.is_satisfied ? 'Wieder öffnen' : 'Erfüllt'}
          </Button>
        )
      )}
      <Button
        type="button"
        size="icon"
        label="Voraussetzung entfernen"
        variant="ghost"
        disabled={rowBusy.isBusy(dependency.id)}
        {...openDialog({ type: 'remove-dependency', dependency })}
      >
        <Unlink className="size-4" />
      </Button>
    </div>
  );
}

export function workLifecycleDependenciesSection({
  record,
  snapshot,
  isManager,
  rowBusy,
  openDialog,
}: WorkLifecycleDependenciesSectionProps) {
  const cancelled = snapshot.targetType === 'project' && snapshot.executionState === 'cancelled';
  const add = { 'aria-label': 'Voraussetzung hinzufügen', ...openDialog({ type: 'dependency' }) };
  const label = record ? 'Hinzufügen' : add['aria-label'];
  return (
    <section>
      <div className={pointHeader(record)}>
        {record ? (
          <SectionTitle className="text-foreground">Voraussetzungen</SectionTitle>
        ) : (
          <h3 className="text-sm font-medium">Voraussetzungen</h3>
        )}
        {isManager && !cancelled && (
          <Button type="button" size="sm" variant="ghost" flushStart {...add}>
            <Plus className="size-4" />
            {label}
          </Button>
        )}
      </div>
      {snapshot.dependencies.length === 0 ? (
        <EmptyState
          size="compact"
          title={NO_DEPENDENCIES.title}
          reason={NO_DEPENDENCIES.reason}
          nextStep={
            cancelled
              ? 'Im Verlauf siehst du die bisherigen Änderungen.'
              : isManager
                ? NO_DEPENDENCIES.nextStep(label)
                : 'Das Büro trägt Voraussetzungen ein, wenn vorher etwas fertig sein muss.'
          }
        />
      ) : (
        snapshot.dependencies.map((dependency) => (
          <div key={dependency.id} data-testid="work-dependency-row" className="border-t py-3 text-sm">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="font-medium">{dependency.description || 'Verknüpfte Arbeit'}</p>
                <p className="text-muted-foreground">
                  {WORK_DEPENDENCY_EFFECT_LABELS[dependency.effect]} ·{' '}
                  {dependency.is_satisfied ? 'erfüllt' : 'offen'}
                </p>
              </div>
              {isManager && (
                <DependencyRowActions dependency={dependency} rowBusy={rowBusy} openDialog={openDialog} />
              )}
            </div>
          </div>
        ))
      )}
    </section>
  );
}
