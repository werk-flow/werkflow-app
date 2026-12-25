'use client';

import { useState, type ReactElement } from 'react';

import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { StaleRegion } from '@/components/shared/stale-region';
import { ErrorText } from '@/components/ui/error-text';
import { DetailColumns } from '@/components/shared/detail-columns';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { Field } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { transitionInstalledEquipment } from '@/lib/installed-equipment/actions';
import {
  EQUIPMENT_STATE_LABELS,
  getAllowedEquipmentTransitions,
  type EquipmentDetail,
  type EquipmentState,
} from '@/lib/installed-equipment/types';
import type { OrganizationDocument } from '@/lib/documents/types';
import type { EquipmentOpenFinding } from '@/lib/installed-equipment/open-findings-reads';
import { equipmentActionForm, EquipmentActionReasonField, useChoiceRefusal } from './equipment-action-form';
import {
  EquipmentDataSection,
  EquipmentDetailHeader,
  EquipmentHistorySection,
} from './equipment-detail-sections';
import { EquipmentDetailSidebar } from './equipment-detail-sidebar';
import { EquipmentFormDialog } from './equipment-form-dialog';
import { EquipmentOpenFindingsSection } from './equipment-open-findings';
import { EquipmentPredecessorHistorySection } from './equipment-predecessor-history';
import { EquipmentArchiveDialog, EquipmentCorrectionDialog } from './equipment-reason-confirm-dialogs';
import { EquipmentSourceDialog } from './equipment-source-dialog';
import { EquipmentWorkLinkDialog } from './equipment-work-link-dialog';
import {
  useEquipmentDetailActions,
  type EquipmentActionDialogProps,
  type EquipmentDetailActions,
} from './use-equipment-detail-actions';

// Only managers replace an Anlage, and rarely. The replace form with its
// carry-over choice downloads on intent or first open, so the Anlage detail's
// static graph, and the chunks every route shares with it, stay as they were
// (docs/technical/performance.md).
const ReplaceDialog = lazyDialog(() =>
  import('./equipment-carry-over').then((loaded) => loaded.EquipmentReplaceDialog),
);

type EquipmentStateDialogProps = EquipmentActionDialogProps & {
  transitionStates: EquipmentState[];
  targetState: EquipmentState;
  setTargetState: (state: EquipmentState) => void;
};

// Stays in this file: the state Select is registered here as a bounded runtime
// choice (lib/ui/select-registry.test.ts).
function EquipmentStateDialog({
  open,
  onOpenChange,
  actions,
  transitionStates,
  targetState,
  setTargetState,
}: EquipmentStateDialogProps): ReactElement {
  const { item, reason, reasonError, perform, rejectInvalid, errorFor } = actions;
  const { choiceError, formError, watchChoice } = useChoiceRefusal(targetState, errorFor('state'));

  /** Records the chosen state change with its reason, unless the reason is missing. */
  function submitState(): void {
    if (rejectInvalid('state', { 'equipment-state-reason': reasonError })) return;
    perform(
      'state',
      () =>
        watchChoice(
          transitionInstalledEquipment({
            equipmentId: item.id,
            expectedVersion: item.version,
            toState: targetState,
            effectiveAt: new Date().toISOString(),
            reason,
            idempotencyKey: crypto.randomUUID(),
          }),
        ),
      () => onOpenChange(false),
    );
  }

  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Zustand ändern"
      size="form"
      description="Die Änderung wird mit Zeitpunkt, Person und Begründung in der Historie festgehalten."
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: equipmentActionForm({
          actions,
          scope: 'state',
          fields: (
            <>
              <Field
                density="form"
                label="Neuer Zustand"
                htmlFor="equipment-target-state"
                error={choiceError}
              >
                <Select value={targetState} onValueChange={(value: EquipmentState) => setTargetState(value)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {transitionStates.map((state) => (
                      <SelectItem key={state} value={state}>
                        {EQUIPMENT_STATE_LABELS[state]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <EquipmentActionReasonField actions={actions} scope="state" id="equipment-state-reason" />
            </>
          ),
          focusField: 'equipment-target-state',
          submitLabel: 'Änderung speichern',
          error: formError,
          onSubmit: submitState,
        }),
      }}
    />
  );
}

/** A dialog opens without the reason, the marked fields and the failure of the one before it. */
function startAction({ clearReason, setError }: EquipmentDetailActions): void {
  clearReason();
  setError(null);
}

/** Which of the detail page's dialogs is open. */
function useEquipmentDialogs() {
  const [editOpen, setEditOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [workLinkOpen, setWorkLinkOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  return {
    editOpen,
    setEditOpen,
    replaceOpen,
    setReplaceOpen,
    statusOpen,
    setStatusOpen,
    correctionOpen,
    setCorrectionOpen,
    archiveOpen,
    setArchiveOpen,
    workLinkOpen,
    setWorkLinkOpen,
    sourceOpen,
    setSourceOpen,
  };
}

type EquipmentDialogs = ReturnType<typeof useEquipmentDialogs>;

type EquipmentDetailRegionProps = {
  actions: EquipmentDetailActions;
  dialogs: EquipmentDialogs;
  documents: OrganizationDocument[];
  documentsLoadFailed: boolean;
  openFindings: EquipmentOpenFinding[] | null;
  terminalEvent: EquipmentDetail['events'][number] | undefined;
  transitionStates: EquipmentState[];
  onChangeState: () => void;
};

/** The documents linked to the Anlage, or the failure of their read. */
function EquipmentDocuments({
  item,
  documents,
  loadFailed,
}: {
  item: EquipmentDetail;
  documents: OrganizationDocument[];
  loadFailed: boolean;
}): ReactElement {
  if (loadFailed) {
    return <RegionLoadError title="Dokumente und Bilder konnten nicht geladen werden" />;
  }
  return (
    <ContextualDocumentsSection
      title="Dokumente & Bilder"
      description="Dokumente werden aus der zentralen Dokumentenablage verknüpft. Es entsteht keine Dateikopie."
      documents={documents}
      documentTarget={{ kind: 'equipment', equipmentId: item.id }}
      contextLabel={item.name}
      canUpload
      canManage
      keepUploadedDocumentsVisible
    />
  );
}

/** The record's header, data, documents, history and sidebar, behind the live view's stale state. */
function EquipmentDetailRegion({
  actions,
  dialogs,
  documents,
  documentsLoadFailed,
  openFindings,
  terminalEvent,
  transitionStates,
  onChangeState,
}: EquipmentDetailRegionProps): ReactElement {
  const { busy, live, item } = actions;
  const headerBusy = busy.isBusy('state') || busy.isBusy('correction') || busy.isBusy('archive');
  const replaceWaiting = ReplaceDialog.useWaiting(dialogs.replaceOpen);
  return (
    <StaleRegion stale={live.isStale} onRetry={live.replace} className="space-y-6">
      <EquipmentDetailHeader
        item={item}
        headerBusy={headerBusy}
        canChangeState={!(item.archivedAt || item.voidedAt || transitionStates.length === 0)}
        onEdit={() => dialogs.setEditOpen(true)}
        onReplace={() => dialogs.setReplaceOpen(true)}
        onReplaceIntent={ReplaceDialog.preload}
        replaceWaiting={replaceWaiting}
        onChangeState={onChangeState}
      />

      {item.voidedAt && (
        <p role="status" className="rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm">
          Dieser Nachfolger wurde durch eine Korrektur als irrtümlich erfasst markiert. Seine Historie bleibt
          erhalten.
        </p>
      )}
      <ErrorText>{actions.pageError}</ErrorText>

      <DetailColumns layout="main-and-wide-aside">
        <div className="min-w-0 space-y-6">
          <EquipmentDataSection item={item} detailsBusy={busy.isBusy('details')} />

          <EquipmentDocuments item={item} documents={documents} loadFailed={documentsLoadFailed} />

          <EquipmentOpenFindingsSection equipmentId={item.id} initial={openFindings} />

          <EquipmentHistorySection events={item.events} sourceBusy={busy.isBusy('source')} />
          {/* Another Anlage starts the paging over; the section itself drops older
              pages when its refreshed first page changes. */}
          <EquipmentPredecessorHistorySection
            key={item.id}
            equipmentId={item.id}
            initial={item.predecessorHistory}
          />
        </div>

        <EquipmentDetailSidebar
          actions={actions}
          canCorrectTerminalAction={Boolean(terminalEvent && !item.archivedAt)}
          onOpenWorkLink={() => {
            startAction(actions);
            dialogs.setWorkLinkOpen(true);
          }}
          onOpenSource={() => {
            startAction(actions);
            dialogs.setSourceOpen(true);
          }}
          onOpenCorrection={() => {
            startAction(actions);
            dialogs.setCorrectionOpen(true);
          }}
          onOpenArchive={() => {
            startAction(actions);
            dialogs.setArchiveOpen(true);
          }}
        />
      </DetailColumns>
    </StaleRegion>
  );
}

type EquipmentDetailContentProps = {
  initial: EquipmentDetail;
  documents: OrganizationDocument[];
  documentsLoadFailed: boolean;
  /** The open Mängel the page read; null when that read failed. */
  openFindings: EquipmentOpenFinding[] | null;
};

export function EquipmentDetailContent({
  initial,
  documents,
  documentsLoadFailed,
  openFindings,
}: EquipmentDetailContentProps): ReactElement {
  const actions = useEquipmentDetailActions(initial);
  const { busy, live, item } = actions;
  const dialogs = useEquipmentDialogs();
  const { editOpen, setEditOpen, replaceOpen, setReplaceOpen, statusOpen, setStatusOpen } = dialogs;
  const { correctionOpen, setCorrectionOpen, archiveOpen, setArchiveOpen } = dialogs;
  const { workLinkOpen, setWorkLinkOpen, sourceOpen, setSourceOpen } = dialogs;
  const [targetState, setTargetState] = useState<EquipmentState>('inactive');
  const terminalEvent = item.events.find(
    (event) => event.eventType === 'replaced' || event.eventType === 'decommissioned',
  );
  const transitionStates = getAllowedEquipmentTransitions(item.state);

  function openStatusDialog(): void {
    const [firstTransition] = transitionStates;
    if (!firstTransition) return;
    startAction(actions);
    setTargetState(firstTransition);
    setStatusOpen(true);
  }

  return (
    <>
      <EquipmentDetailRegion
        actions={actions}
        dialogs={dialogs}
        documents={documents}
        documentsLoadFailed={documentsLoadFailed}
        openFindings={openFindings}
        terminalEvent={terminalEvent}
        transitionStates={transitionStates}
        onChangeState={openStatusDialog}
      />

      {editOpen && (
        <EquipmentFormDialog
          open
          onOpenChange={setEditOpen}
          mode="edit"
          initial={item}
          onSaved={() => void busy.run('details', live.refresh)}
        />
      )}
      {replaceOpen && <ReplaceDialog.Dialog open onOpenChange={setReplaceOpen} initial={item} />}

      <EquipmentStateDialog
        open={statusOpen}
        onOpenChange={setStatusOpen}
        actions={actions}
        transitionStates={transitionStates}
        targetState={targetState}
        setTargetState={setTargetState}
      />

      <EquipmentWorkLinkDialog open={workLinkOpen} onOpenChange={setWorkLinkOpen} actions={actions} />

      {sourceOpen && <EquipmentSourceDialog open onOpenChange={setSourceOpen} actions={actions} />}

      <EquipmentCorrectionDialog
        open={correctionOpen}
        onOpenChange={setCorrectionOpen}
        actions={actions}
        terminalEvent={terminalEvent}
      />

      <EquipmentArchiveDialog open={archiveOpen} onOpenChange={setArchiveOpen} actions={actions} />
    </>
  );
}
