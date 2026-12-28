'use client';

import { useState, type ReactElement } from 'react';

import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { Archive, ArchiveRestore, RefreshCw, Replace } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { InlinePending } from '@/components/ui/inline-pending';
import { SectionError } from '@/components/ui/section-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { RecordPage } from '@/components/shared/record-page';
import type { RecordAction } from '@/components/shared/record-actions';
import { caseContactLinks } from '@/lib/service-cases/contact-links';
import { callContact, routeToSite, editCase, caseDocumentNote } from './service-case-record';
import {
  changeState,
  equipmentBack,
  equipmentRecordActions,
  historyHeading,
  linkSource,
} from './equipment-record';
import { ErrorText } from '@/components/ui/error-text';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { Field } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { transitionInstalledEquipment } from '@/lib/installed-equipment/actions';
import {
  EQUIPMENT_STATE_LABELS,
  EQUIPMENT_CATEGORY_LABELS,
  getAllowedEquipmentTransitions,
  type EquipmentDetail,
  type EquipmentState,
} from '@/lib/installed-equipment/types';
import type { OrganizationDocument } from '@/lib/documents/types';
import type { EquipmentOpenFinding } from '@/lib/installed-equipment/open-findings-reads';
import { equipmentActionForm, EquipmentActionReasonField, useChoiceRefusal } from './equipment-action-form';
import { EquipmentDataSection, EquipmentHistoryTimeline } from './equipment-detail-sections';
import {
  EquipmentWorkLinksSection,
  EquipmentIdentifiersSection,
  EquipmentCustomer,
  EquipmentRelations,
} from './equipment-detail-sidebar';
import { EquipmentFormDialog } from './equipment-form-dialog';
import { useEquipmentOpenFindings } from './equipment-open-findings';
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
  allowed: ReturnType<typeof equipmentRecordActions>;
  transitionStates: EquipmentState[];
  onChangeState: () => void;
};

/** The documents linked to the Anlage, or the failure of their read. */
function equipmentDocuments(props: EquipmentDetailRegionProps): ReactElement {
  const { item, live } = props.actions;
  if (props.documentsLoadFailed) {
    return <RegionLoadError title="Dokumente und Bilder konnten nicht geladen werden" />;
  }
  return (
    <ContextualDocumentsSection
      title="Dokumente & Bilder"
      showCount
      bare
      retryStale={live.isStale ? live.replace : undefined}
      emphasizeUpload={false}
      description={caseDocumentNote}
      documents={props.documents}
      documentTarget={{ kind: 'equipment', equipmentId: item.id }}
      contextLabel={item.name}
      canUpload
      canManage
      keepUploadedDocumentsVisible
    />
  );
}

function equipmentTools({ actions, dialogs, allowed }: EquipmentDetailRegionProps, waiting: boolean) {
  const { item, live, busy } = actions;
  const stale = live.isStale;
  const edit = {
    ...editCase,
    disabled: stale || !allowed.canEdit,
    onClick: () => dialogs.setEditOpen(true),
  };
  const { phone, route } = caseContactLinks(item, stale);
  const quick: RecordAction[] = [];
  if (phone) quick.push({ ...callContact, href: phone });
  if (route) quick.push({ ...routeToSite, href: route });
  const menu: RecordAction[] = [];
  if (allowed.canReplace)
    menu.push({
      id: 'ersetzen',
      icon: Replace,
      label: 'Ersetzen',
      onClick: () => dialogs.setReplaceOpen(true),
      preload: ReplaceDialog.preload,
      pending: waiting,
      disabled: stale,
    });
  if (allowed.terminalEvent)
    menu.push({
      id: 'korrektur',
      icon: RefreshCw,
      label: 'Abschlussaktion korrigieren',
      disabled: stale,
      onClick: () => {
        startAction(actions);
        dialogs.setCorrectionOpen(true);
      },
    });
  if (allowed.canToggleArchive)
    menu.push({
      id: 'archiv',
      label: item.archivedAt ? 'Aus Archiv wiederherstellen' : 'Archivieren',
      icon: item.archivedAt ? ArchiveRestore : Archive,
      disabled: stale,
      onClick: () => {
        startAction(actions);
        dialogs.setArchiveOpen(true);
      },
    });
  return {
    action: edit,
    quick: [...quick, edit],
    menu,
    badges: (
      <>
        <Badge variant="plain">{item.archivedAt ? 'Archiviert' : EQUIPMENT_STATE_LABELS[item.state]}</Badge>
        <InlinePending
          active={
            busy.isBusy('state') ||
            busy.isBusy('correction') ||
            busy.isBusy('archive') ||
            busy.isBusy('details')
          }
          label="Änderungen werden übernommen"
        />
        <span>{EQUIPMENT_CATEGORY_LABELS[item.category]}</span>
      </>
    ),
  };
}

function EquipmentFeedback({ actions }: { actions: EquipmentDetailActions }) {
  return (
    <>
      {actions.live.isStale && (
        <SectionError title="Die Anlage konnte nicht aktualisiert werden" onRetry={actions.live.replace}>
          Angezeigt wird der letzte bekannte Stand.
        </SectionError>
      )}
      {actions.item.voidedAt && (
        <ErrorText className="text-warning-text">
          Dieser Nachfolger wurde durch eine Korrektur als irrtümlich erfasst markiert. Seine Historie bleibt
          erhalten.
        </ErrorText>
      )}
      <ErrorText>{actions.pageError}</ErrorText>
    </>
  );
}

/** Links and commands depend on the current record. The header owns their shared retry. */
function ready(content: ReactElement, live?: EquipmentDetailActions['live']) {
  if (!live) return { kind: 'ready', content } as const;
  const guarded = (
    <StaleRegion stale={live.isStale} onRetry={live.replace} notice={null}>
      {content}
    </StaleRegion>
  );
  return { kind: 'ready', content: guarded } as const;
}

function equipmentGroups(props: EquipmentDetailRegionProps) {
  const { actions, dialogs } = props;
  const { item, live, busy } = actions;
  const stale = live.isStale;
  const customer = ready(<EquipmentCustomer item={item} stale={stale} />, live);
  const hasRelations = item.parent || item.components.length || item.predecessor || item.successor;
  const relations = {
    id: 'beziehungen',
    title: 'Anlagenbeziehungen',
    state: ready(<EquipmentRelations item={item} />, live),
  };
  const history = {
    id: 'historie',
    ...historyHeading,
    action: {
      ...linkSource,
      pending: busy.isBusy('source'),
      disabled: stale,
      onClick: () => {
        startAction(actions);
        dialogs.setSourceOpen(true);
      },
    },
    state: ready(<EquipmentHistoryTimeline events={item.events} />, live),
  };
  const previous = {
    id: 'vorgaenger',
    title: 'Historie beim Vorgänger',
    note: 'Was an der ersetzten Anlage passiert ist, neueste zuerst.',
    state: ready(
      <EquipmentPredecessorHistorySection
        key={item.id}
        equipmentId={item.id}
        initial={item.predecessorHistory}
        stale={stale}
      />,
      live,
    ),
  };
  return {
    facts: [
      { id: 'kunde', title: 'Kunde & Einsatzort', state: customer },
      { id: 'kennungen', title: 'Kennungen', state: ready(<EquipmentIdentifiersSection item={item} />) },
    ],
    side: {
      afterMain: hasRelations ? [relations] : [],
      afterFacts: [{ id: 'dokumente', state: ready(equipmentDocuments(props), live) }],
    },
    history: [history, ...(item.predecessorHistory.events.length ? [previous] : [])],
  };
}

function EquipmentDetailRegion(props: EquipmentDetailRegionProps): ReactElement {
  const { actions, dialogs, openFindings, transitionStates, onChangeState } = props;
  const { item, live } = actions;
  const tools = equipmentTools(props, ReplaceDialog.useWaiting(dialogs.replaceOpen));
  const findings = useEquipmentOpenFindings({ equipmentId: item.id, initial: openFindings });
  const canChange = props.allowed.canEdit && transitionStates.length > 0;
  const work = (
    <EquipmentWorkLinksSection
      actions={actions}
      onOpenWorkLink={() => {
        startAction(actions);
        dialogs.setWorkLinkOpen(true);
      }}
    />
  );
  return (
    <RecordPage
      variant="standard"
      back={equipmentBack}
      number={item.equipmentNumber}
      state={{
        kind: 'ready',
        title: item.name,
        customer: item.clientName,
        address: item.siteAddress,
        ...tools,
        feedback: <EquipmentFeedback actions={actions} />,
        main: [
          ...(findings ? [{ id: 'maengel', state: ready(findings, live) }] : []),
          {
            id: 'daten',
            title: 'Anlagendaten',
            stacked: true,
            ...(canChange && {
              action: {
                ...changeState,
                disabled: live.isStale,
                onClick: onChangeState,
              },
            }),
            state: ready(<EquipmentDataSection item={item} />),
          },
          { id: 'arbeit', state: ready(work, live) },
        ],
        ...equipmentGroups(props),
      }}
    />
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
  const allowed = equipmentRecordActions(item);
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
        allowed={allowed}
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
        terminalEvent={allowed.terminalEvent}
      />

      <EquipmentArchiveDialog open={archiveOpen} onOpenChange={setArchiveOpen} actions={actions} />
    </>
  );
}
