'use client';

import { NO_BLOCKERS, pointHeader } from './work-lifecycle-empty';
import { Plus } from 'lucide-react';

import { SectionTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { InlinePending } from '@/components/ui/inline-pending';
import { formatGermanDate } from '@/lib/utils';
import {
  WORK_BLOCKER_REASON_LABELS,
  type WorkBlocker,
  type WorkLifecycleSnapshot,
} from '@/lib/work-lifecycle/types';
import type { WorkLifecycleDialogOpener } from './work-lifecycle-dialog-state';

type WorkLifecycleBlockersSectionProps = {
  record?: boolean;
  snapshot: WorkLifecycleSnapshot;
  isManager: boolean;
  readOnly: boolean;
  promotedParking: string | undefined;
  ownerNames: Map<string, string>;
  ownOwnerId: string | null;
  rowBusy: { isBusy: (id: string) => boolean };
  openDialog: WorkLifecycleDialogOpener;
};

/** Continue a parked target, or edit and resolve a blocker. */
function BlockerRowActions({
  blocker,
  rowBusy,
  openDialog,
}: {
  blocker: WorkBlocker;
  rowBusy: WorkLifecycleBlockersSectionProps['rowBusy'];
  openDialog: WorkLifecycleBlockersSectionProps['openDialog'];
}) {
  return (
    <div className="flex items-center gap-1">
      <InlinePending active={rowBusy.isBusy(blocker.id)} label="Blocker wird aktualisiert" />
      {blocker.kind === 'parking' ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={rowBusy.isBusy(blocker.id)}
          {...openDialog({ type: 'unpark', blocker })}
        >
          Weiterplanen
        </Button>
      ) : (
        <>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            flushStart
            disabled={rowBusy.isBusy(blocker.id)}
            {...openDialog({ type: 'blocker', blocker })}
          >
            Bearbeiten
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={rowBusy.isBusy(blocker.id)}
            {...openDialog({ type: 'resolve-blocker', blocker })}
          >
            Lösen
          </Button>
        </>
      )}
    </div>
  );
}

export function workLifecycleBlockersSection({
  record,
  snapshot,
  isManager,
  readOnly,
  promotedParking,
  ownerNames,
  ownOwnerId,
  rowBusy,
  openDialog,
}: WorkLifecycleBlockersSectionProps) {
  const add = { 'aria-label': 'Blocker hinzufügen', ...openDialog({ type: 'blocker' }) };
  return (
    <section>
      <div className={pointHeader(record)}>
        {record ? (
          <SectionTitle className="text-foreground">Blocker & Parkplatz</SectionTitle>
        ) : (
          <h3 className="text-sm font-medium">Blocker & Parkplatz</h3>
        )}
        {!(snapshot.targetType === 'project' && snapshot.executionState === 'cancelled') &&
          !readOnly &&
          (isManager || snapshot.targetType === 'job') && (
            <Button type="button" size="sm" variant="ghost" flushStart {...add}>
              <Plus className="size-4" />
              {record ? 'Hinzufügen' : 'Blocker hinzufügen'}
            </Button>
          )}
      </div>
      {snapshot.blockers.length === 0 ? (
        <EmptyState size="compact" title={NO_BLOCKERS.title} reason={NO_BLOCKERS.reason} done />
      ) : (
        snapshot.blockers.map((blocker) => (
          <div key={blocker.id} className="border-t py-3 text-sm">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="font-medium">
                  {blocker.kind === 'parking'
                    ? 'Geparkt'
                    : blocker.reason
                      ? WORK_BLOCKER_REASON_LABELS[blocker.reason]
                      : 'Kontext fehlt (Altbestand)'}
                </p>
                <p className="text-muted-foreground">
                  {blocker.details || 'Kein nächster Schritt beschrieben.'}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Verantwortlich:{' '}
                  {blocker.responsible_employee_record_id
                    ? (ownerNames.get(blocker.responsible_employee_record_id) ?? 'Unbekannt')
                    : 'nicht hinterlegt'}{' '}
                  · Wiedervorlage: {formatGermanDate(blocker.next_review_date, { empty: 'Ohne Datum' })}
                </p>
              </div>
              {!readOnly &&
                blocker.id !== promotedParking &&
                (isManager ||
                  (blocker.kind === 'blocker' &&
                    ownOwnerId !== null &&
                    blocker.responsible_employee_record_id === ownOwnerId)) && (
                  <BlockerRowActions blocker={blocker} rowBusy={rowBusy} openDialog={openDialog} />
                )}
            </div>
          </div>
        ))
      )}
    </section>
  );
}

type WorkLifecycleResolvedBlockersProps = {
  snapshot: WorkLifecycleSnapshot;
  openDialog: WorkLifecycleDialogOpener;
};

export function WorkLifecycleResolvedBlockers({ snapshot, openDialog }: WorkLifecycleResolvedBlockersProps) {
  return (
    <FormDisclosure label="Gelöste Blocker">
      <div className="pt-3">
        {snapshot.resolvedBlockers.map((blocker) => (
          <div
            key={blocker.id}
            className="flex flex-col items-start gap-2 border-t py-3 text-sm sm:flex-row sm:justify-between"
          >
            <div>
              <p className="font-medium">
                {blocker.reason ? WORK_BLOCKER_REASON_LABELS[blocker.reason] : 'Gelöster Altbestand'}
              </p>
              <p className="text-muted-foreground">{blocker.resolution_note || 'Ohne Lösungsnotiz'}</p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              {...openDialog({ type: 'reopen-blocker', blocker })}
            >
              Wieder öffnen
            </Button>
          </div>
        ))}
      </div>
    </FormDisclosure>
  );
}
