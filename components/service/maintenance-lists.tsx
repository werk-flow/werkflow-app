'use client';

import type { ReactElement } from 'react';
import Link from 'next/link';

import { PreviewOpener } from '@/components/shared/list-preview';
import { ListResultRow } from '@/components/shared/list-rows';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { InlinePending } from '@/components/ui/inline-pending';
import { TableRow } from '@/components/ui/table';
import { maintenanceContractHref } from '@/lib/maintenance/contract-page';
import {
  MAINTENANCE_COVERAGE_STATUS_LABELS,
  MAINTENANCE_RENEWAL_SIGNAL_LABELS,
  type MaintenanceWorkspace,
} from '@/lib/maintenance/types';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import type { MaintenanceCoveragePendingDraft } from './maintenance-coverage-dialog';
import {
  formatMaintenanceDate,
  MaintenanceCell,
  MaintenanceRows,
  PREVIEW_OPENER,
  previewOnClick,
  type MaintenanceColumn,
  type MaintenanceRowPreview,
} from './maintenance-rows';

const COVERAGE_COLUMNS: readonly MaintenanceColumn[] = [
  { id: 'contract', header: 'Wartungsvertrag', className: 'max-w-0' },
  { id: 'client', header: 'Kunde & Einsatzort', className: 'max-w-0' },
  { id: 'review', header: 'Wiedervorlage', className: 'max-w-0', width: '12rem' },
  { id: 'action', header: 'Aktion', className: 'max-w-0', width: '16.5rem' },
];

export type MaintenanceCoverage = MaintenanceWorkspace['coverages'][number];

export const ALL_SITES = 'Alle Einsatzorte';

/** How many running plans a contract holds, in words. */
function runningPlansLabel(count: number): string {
  if (count === 0) return 'Kein laufender Plan';
  return count === 1 ? '1 laufender Plan' : `${count} laufende Pläne`;
}

const NO_REFERENCE = 'Keine Referenz';

function Reference({ value }: { value: string | null }): ReactElement {
  return <>{value ?? NO_REFERENCE}</>;
}
const SAVING_CONTRACT = 'Wartungsvertrag wird gespeichert';

function StackedPendingCoverage({ draft }: { draft: MaintenanceCoveragePendingDraft }): ReactElement {
  return (
    <div data-pending-row="" {...unconfirmedMarker(true)}>
      <ListResultRow
        pending
        title={SAVING_CONTRACT}
        meta={
          <div className="min-w-0 space-y-0.5 wrap-anywhere">
            <p>
              <Reference value={draft.reference} />
            </p>
            <p>{draft.clientName}</p>
            <p>{draft.siteName ?? ALL_SITES}</p>
          </div>
        }
      />
    </div>
  );
}

function PendingCoverageRow({ draft }: { draft: MaintenanceCoveragePendingDraft }): ReactElement {
  return (
    <TableRow unconfirmed data-pending-row="" className="text-action">
      <MaintenanceCell>
        <div className="flex items-center gap-2 text-sm font-semibold">
          <span className="min-w-0">{SAVING_CONTRACT}</span>
          <InlinePending active />
        </div>
        <div className="text-xs text-muted-foreground">
          <Reference value={draft.reference} />
        </div>
      </MaintenanceCell>
      <MaintenanceCell>
        <div>{draft.clientName}</div>
        <div className="text-xs text-muted-foreground">{draft.siteName ?? ALL_SITES}</div>
      </MaintenanceCell>
      <MaintenanceCell>{null}</MaintenanceCell>
      <MaintenanceCell>{null}</MaintenanceCell>
    </TableRow>
  );
}

type CoverageRowProps = {
  coverage: MaintenanceCoverage;
  onFollowUpClick: (coverage: MaintenanceCoverage) => void;
  onDocumentsClick: (coverage: MaintenanceCoverage) => void;
};

export const coveragePill = (coverage: MaintenanceCoverage): ReactElement => (
  <StatusPill domain="maintenanceCoverage" state={coverage.status}>
    {MAINTENANCE_COVERAGE_STATUS_LABELS[coverage.status]}
  </StatusPill>
);

function CoverageActions({ coverage, onFollowUpClick, onDocumentsClick }: CoverageRowProps): ReactElement {
  return (
    <div className="flex min-w-0 flex-wrap gap-2">
      <Button type="button" size="sm" variant="outline" onClick={() => onFollowUpClick(coverage)}>
        Wiedervorlage
      </Button>
      <Button type="button" size="sm" variant="outline" onClick={() => onDocumentsClick(coverage)}>
        Dokumente
      </Button>
    </div>
  );
}

function StackedCoverage(props: CoverageRowProps): ReactElement {
  const { coverage } = props;
  return (
    <div data-testid="maintenance-coverage-row">
      <ListResultRow
        link={{ href: maintenanceContractHref(coverage.coverageNumber) }}
        title={coverage.coverageNumber}
        status={coveragePill(coverage)}
        meta={
          <div className="min-w-0 space-y-0.5 wrap-anywhere">
            <p>
              <Reference value={coverage.reference} />
            </p>
            <p>{coverage.clientName}</p>
            <p>
              {coverage.siteName ?? ALL_SITES} · {runningPlansLabel(coverage.runningPlanCount)}
            </p>
            <p>
              {MAINTENANCE_RENEWAL_SIGNAL_LABELS[coverage.renewalSignal]}
              {coverage.reviewDueDate && ` · ${formatMaintenanceDate(coverage.reviewDueDate)}`}
            </p>
          </div>
        }
      />
      <div className="py-3.5 pt-0">
        <CoverageActions {...props} />
      </div>
    </div>
  );
}

function CoverageRow({
  preview,
  ...props
}: CoverageRowProps & { preview: MaintenanceRowPreview }): ReactElement {
  const { coverage } = props;
  return (
    <TableRow
      data-testid="maintenance-coverage-row"
      className="text-action"
      interactive={Boolean(preview.preview)}
      open={preview.current?.id === coverage.id}
      onClick={previewOnClick(coverage.id, preview)}
    >
      <MaintenanceCell>
        <div className="text-sm font-semibold">
          <Link
            href={maintenanceContractHref(coverage.coverageNumber)}
            className="text-primary-text hover:underline"
          >
            {coverage.coverageNumber}
          </Link>
        </div>
        <div className="text-xs text-muted-foreground">
          <PreviewOpener
            className={PREVIEW_OPENER}
            entry={coverage}
            label={`${coverage.coverageNumber}, ${coverage.reference ?? NO_REFERENCE}`}
            preview={preview}
          >
            <Reference value={coverage.reference} />
          </PreviewOpener>
        </div>
        <div className="mt-1 flex">{coveragePill(coverage)}</div>
      </MaintenanceCell>
      <MaintenanceCell>
        <div>{coverage.clientName}</div>
        <div className="text-xs text-muted-foreground">
          <p>{coverage.siteName ?? ALL_SITES}</p>
          <p>{runningPlansLabel(coverage.runningPlanCount)}</p>
        </div>
      </MaintenanceCell>
      <MaintenanceCell>
        <div>{MAINTENANCE_RENEWAL_SIGNAL_LABELS[coverage.renewalSignal]}</div>
        {coverage.reviewDueDate && (
          <div className="text-xs text-muted-foreground">{formatMaintenanceDate(coverage.reviewDueDate)}</div>
        )}
      </MaintenanceCell>
      <MaintenanceCell>
        <CoverageActions {...props} />
      </MaintenanceCell>
    </TableRow>
  );
}

export function MaintenanceCoverageList({
  coverages,
  hasAnyCoverage,
  onResetSearch,
  pendingCoverages,
  onFollowUpClick,
  onDocumentsClick,
  onCreate,
  preview,
}: {
  coverages: MaintenanceCoverage[];
  /** False while the organization has no contract at all, whatever the search. */
  hasAnyCoverage: boolean;
  onResetSearch: () => void;
  pendingCoverages: MaintenanceCoveragePendingDraft[];
  onFollowUpClick: (coverage: MaintenanceCoverage) => void;
  onDocumentsClick: (coverage: MaintenanceCoverage) => void;
  onCreate: () => void;
  preview: MaintenanceRowPreview;
}): ReactElement {
  if (coverages.length === 0 && pendingCoverages.length === 0 && hasAnyCoverage) {
    return (
      <EmptyState
        title="Keine Wartungsverträge gefunden"
        reason="Zu deiner Suche gibt es auf dieser Seite keinen Wartungsvertrag."
        resetLabel="Suche leeren"
        onReset={onResetSearch}
      />
    );
  }
  return coverages.length === 0 && pendingCoverages.length === 0 ? (
    <EmptyState
      title="Noch keine Wartungsverträge"
      reason="Ein Vertrag hält fest, welche Anlagen eines Kunden du regelmäßig wartest: eine Anlage, ein Haus oder alle Häuser."
      action={
        <Button variant="outline" onClick={onCreate}>
          Ersten Wartungsvertrag erfassen
        </Button>
      }
    />
  ) : (
    <MaintenanceRows
      columns={COVERAGE_COLUMNS}
      stacked={
        <>
          {pendingCoverages.map((draft) => (
            <StackedPendingCoverage key={draft.id} draft={draft} />
          ))}
          {coverages.map((coverage) => (
            <StackedCoverage
              key={coverage.id}
              coverage={coverage}
              onFollowUpClick={onFollowUpClick}
              onDocumentsClick={onDocumentsClick}
            />
          ))}
        </>
      }
    >
      {pendingCoverages.map((draft) => (
        <PendingCoverageRow key={draft.id} draft={draft} />
      ))}
      {coverages.map((coverage) => (
        <CoverageRow
          key={coverage.id}
          coverage={coverage}
          onFollowUpClick={onFollowUpClick}
          onDocumentsClick={onDocumentsClick}
          preview={preview}
        />
      ))}
    </MaintenanceRows>
  );
}
