'use client';

import { useId, type ReactElement } from 'react';

import { sectionTitleProps } from '@/components/shared/section-title';
import { Badge, StatusPill, type StatusPillProps } from '@/components/ui/badge';
import { SectionError } from '@/components/ui/section-error';
import { InlinePending } from '@/components/ui/inline-pending';
import type { ReadinessDimension, UnplannedReason } from '@/lib/dispatch/types';
import {
  WORK_EXECUTION_LABELS,
  isTerminalWorkExecutionState,
  type WorkBlocker,
  type WorkExecutionState,
  type WorkLifecycleSnapshot,
} from '@/lib/work-lifecycle/types';
import { PROJECT_READINESS } from './work-lifecycle-empty';
import type { OfficeWork } from './work-lifecycle-office';

/** What unstarted work lacks before it can start: nothing blocks it, but nobody is planned on it. */
const UNPLANNED_START_LABELS: Record<UnplannedReason, string> = {
  no_visit: 'Kein Termin',
  no_assignees: 'Niemand zugewiesen',
};

export const READINESS_CHECK_LABELS: Record<ReadinessDimension['state'], string> = {
  ok: 'Erfüllt',
  warning: 'Prüfen',
  unknown: 'Nicht bewertet',
};

function startReadinessPill(
  snapshot: WorkLifecycleSnapshot,
  canStart: boolean,
): StatusPillProps<'startReadiness'> {
  const domain = 'startReadiness';
  if (snapshot.readinessLoadFailed)
    return { domain, state: 'unknown', children: 'Startbereitschaft unbekannt' };
  if (!canStart) return { domain, state: 'not_ready', children: 'Nicht startbereit' };
  const reason = snapshot.readiness?.unplannedReason;
  return reason
    ? { domain, state: 'unplanned', children: UNPLANNED_START_LABELS[reason] }
    : { domain, state: 'ready', children: 'Startbereit' };
}

type WorkLifecycleStatusHeaderProps = {
  snapshot: WorkLifecycleSnapshot;
  pendingState: WorkExecutionState | null;
  nextAction: string;
  canStart: boolean;
  parking: WorkBlocker | undefined;
  blockingCount: number;
};

export function workLifecycleStatusHeader({
  snapshot,
  pendingState,
  nextAction,
  canStart,
  parking,
  blockingCount,
}: WorkLifecycleStatusHeaderProps) {
  // Static name: the heading text gains a pending label while saving.
  return (
    <div className="flex flex-wrap items-start justify-between gap-3" role="region" aria-label="Arbeitsstand">
      <div>
        <h2 {...sectionTitleProps('text-foreground')}>
          Arbeitsstand
          {pendingState !== null && <InlinePending active label="Arbeitsstand wird gespeichert" />}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">Nächster Schritt: {nextAction}</p>
      </div>
      {workStatusBadges({ snapshot, canStart, parking, blockingCount })}
    </div>
  );
}

export function workStatusBadges({
  snapshot,
  canStart,
  parking,
  blockingCount,
  record,
}: Pick<WorkLifecycleStatusHeaderProps, 'snapshot' | 'canStart' | 'parking' | 'blockingCount'> & {
  record?: ReactElement;
}) {
  const active = !isTerminalWorkExecutionState(snapshot.executionState);
  return (
    <div className="flex flex-wrap gap-2">
      {record ?? (
        <StatusPill domain="work" state={snapshot.executionState}>
          {WORK_EXECUTION_LABELS[snapshot.executionState]}
        </StatusPill>
      )}
      <StatusPill domain="planning" state={snapshot.isPlanned ? 'planned' : 'unplanned'}>
        {snapshot.isPlanned ? 'Geplant' : 'Nicht geplant'}
      </StatusPill>
      {active && (!record || snapshot.readinessLoadFailed) && (
        <StatusPill {...startReadinessPill(snapshot, canStart)} />
      )}
      {active && parking && (
        <StatusPill domain="blocker" state="parking">
          Geparkt
        </StatusPill>
      )}
      {active && blockingCount > 0 && (
        <StatusPill domain="blocker" state="blocker">
          {blockingCount} Blocker
        </StatusPill>
      )}
      {!record && snapshot.isLegacy && snapshot.targetType === 'job' && (
        <Badge variant="outline">Altbestand · noch ohne Verlauf</Badge>
      )}
      {snapshot.isLegacy && snapshot.targetType === 'project' && (
        <Badge variant="outline">Automatisch abgeleitet</Badge>
      )}
    </div>
  );
}

export function WorkLifecycleReadinessSection({
  snapshot,
  onRetry,
  officeChecks,
}: {
  /** The office page's own grid of checks. */
  officeChecks?: OfficeWork['checks'] | undefined;
  snapshot: WorkLifecycleSnapshot;
  /** The awaited retry, such as a live view's `replace`: the button stays pending until it settles. */
  onRetry: () => Promise<unknown>;
}) {
  const titleId = useId();
  // A scheduled visit counts as planned even after it ends. Readiness looks ahead only.
  const checks = snapshot.readiness;
  const dimensions =
    checks?.unplannedReason === 'no_visit' && snapshot.isPlanned
      ? checks.dimensions.map((check) =>
          check.key === 'capacity' || check.key === 'qualification'
            ? { ...check, details: ['Kein weiterer Termin geplant.'] }
            : check,
        )
      : checks?.dimensions;
  const Heading = officeChecks ? 'h2' : 'h3';
  return (
    <section className="space-y-2" aria-labelledby={titleId}>
      <Heading id={titleId} {...sectionTitleProps('text-foreground')}>
        Einsatzbereitschaft
      </Heading>
      {snapshot.readinessLoadFailed ? (
        <SectionError title="Die Einsatzbereitschaft konnte nicht geladen werden" onRetry={onRetry}>
          Es wird nichts als erfüllt angenommen.
        </SectionError>
      ) : officeChecks && dimensions ? (
        officeChecks(dimensions, onRetry)
      ) : dimensions ? (
        <div className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
          {dimensions.map((dimension) => (
            <div key={dimension.key} className="border-t py-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{dimension.label}</span>
                <StatusPill domain="readinessCheck" state={dimension.state}>
                  {READINESS_CHECK_LABELS[dimension.state]}
                </StatusPill>
              </div>
              {/* A warning lists every affected person once; a met or unassessed dimension says it once. */}
              {checkDetails(dimension).map((detail) => (
                <p key={detail} className="mt-1 text-xs wrap-anywhere text-muted-foreground">
                  {detail}
                </p>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{PROJECT_READINESS}</p>
      )}
    </section>
  );
}

export function checkDetails(dimension: ReadinessDimension) {
  return [...new Set(dimension.state === 'warning' ? dimension.details : dimension.details.slice(0, 1))];
}
