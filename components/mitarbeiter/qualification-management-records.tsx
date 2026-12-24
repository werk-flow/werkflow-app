'use client';

import { Award } from 'lucide-react';
import { Section } from '@/components/shared/section';
import type { useBusyIds } from '@/hooks/use-busy-id';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import { updateEmployeeCapability } from '@/lib/qualifications/actions';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import type {
  EmployeeCapabilityRecord,
  EvidenceState,
  QualificationWorkspace,
} from '@/lib/qualifications/types';

import { ManagementRow } from './management-row';
import { editorFocusKey, type EditorAction } from './use-qualification-management-editor-focus';
import type {
  QualificationManagementGrantFormState,
  QualificationManagementRecordListState,
} from './use-qualification-management-grant-form';
import { formatGermanDate } from '@/lib/utils';

type QualificationManagementCapability = QualificationWorkspace['capabilities'][number];
type QualificationManagementEmployee = QualificationWorkspace['employees'][number];

type QualificationManagementRecordListProps = {
  recordList: QualificationManagementRecordListState;
  definitionById: Map<string, QualificationManagementCapability>;
  employeeById: Map<string, QualificationManagementEmployee>;
  form: QualificationManagementGrantFormState;
  /** The form took this entry over. */
  onOpenEditor: (recordId: string, action: EditorAction) => void;
  anyBusy: boolean;
  runAction: ReturnType<typeof useBusyIds>['run'];
  settleRecord: (recordId: string) => void;
};

export function QualificationManagementRecordList({
  recordList,
  definitionById,
  employeeById,
  form,
  onOpenEditor,
  anyBusy,
  runAction,
  settleRecord,
}: QualificationManagementRecordListProps) {
  const entries = recordList.items.flatMap(({ item: record, isOptimistic }) => {
    const definition = definitionById.get(record.capabilityId);
    const employee = employeeById.get(record.employeeRecordId);
    return definition && employee ? [{ record, isOptimistic, definition, employee }] : [];
  });
  return (
    <Section
      title="Aktuelle Einträge"
      {...(entries.length > 0 && { count: entries.length })}
      state={
        recordList.items.length === 0
          ? {
              kind: 'empty',
              empty: {
                size: 'compact',
                title: 'Noch keine Einträge zugeordnet.',
                reason: 'Noch hat niemand eine Fähigkeit oder Zertifizierung zugeordnet bekommen.',
                nextStep: 'Ordne sie oben einer Person zu.',
              },
            }
          : {
              kind: 'ready',
              content: (
                <div className="divide-y">
                  {entries.map((entry) => (
                    <QualificationManagementRecordRow
                      key={entry.record.id}
                      {...entry}
                      recordList={recordList}
                      form={form}
                      onOpenEditor={onOpenEditor}
                      anyBusy={anyBusy}
                      runAction={runAction}
                      settleRecord={settleRecord}
                    />
                  ))}
                </div>
              ),
            }
      }
    />
  );
}

type QualificationManagementRecordActionsProps = {
  record: EmployeeCapabilityRecord;
  definition: QualificationManagementCapability;
  isOptimistic: boolean;
  recordList: QualificationManagementRecordListState;
  form: QualificationManagementGrantFormState;
  /** The form took this entry over. */
  onOpenEditor: (recordId: string, action: EditorAction) => void;
  anyBusy: boolean;
  runAction: ReturnType<typeof useBusyIds>['run'];
  settleRecord: (recordId: string) => void;
};

const EVIDENCE_TEXT = {
  received: 'erhalten',
  pending: 'ausstehend',
  not_required: 'nicht erforderlich',
} as const satisfies Record<EvidenceState, string>;

function QualificationManagementRecordRow({
  employee,
  ...actionsProps
}: QualificationManagementRecordActionsProps & {
  employee: QualificationManagementEmployee;
}) {
  const { record, definition, isOptimistic } = actionsProps;

  const isCertification = definition.kind === 'certification';

  return (
    <ManagementRow
      data-testid="employee-capability-row"
      data-employee-name={employee.displayName}
      data-capability-name={definition.name}
      icon={Award}
      title={
        <>
          <p className="flex items-center gap-2 text-sm font-semibold">
            {definition.name} · {employee.displayName}
            <InlinePending active={isOptimistic} />
          </p>
          <p className="text-xs tabular-nums text-muted-foreground">
            <span className="whitespace-nowrap">ab {formatGermanDate(record.validFrom)}</span>
            {record.validUntil && (
              <>
                {' '}
                <span className="whitespace-nowrap">bis {formatGermanDate(record.validUntil)}</span>
              </>
            )}
            {isCertification &&
              ` · ${record.confirmationStatus === 'confirmed' ? 'intern bestätigt' : 'nicht bestätigt'} · Nachweis: ${EVIDENCE_TEXT[record.evidenceState]}`}
          </p>
        </>
      }
      actions={<QualificationManagementRecordActions {...actionsProps} />}
    />
  );
}

type RecordFormSetters = Pick<
  QualificationManagementGrantFormState,
  | 'setEmployeeRecordId'
  | 'setCapabilityId'
  | 'setValidFrom'
  | 'setValidUntil'
  | 'setIssuer'
  | 'setRenewalDueDate'
  | 'setOperationalNote'
  | 'setConfirmed'
  | 'setEvidenceState'
  | 'setSupersedesId'
  | 'setEditingRecordId'
  | 'setGrantError'
>;

/** Fills the grant form with an entry to edit it. */
function editRecordInForm(record: EmployeeCapabilityRecord, form: RecordFormSetters) {
  const {
    setEmployeeRecordId,
    setCapabilityId,
    setValidFrom,
    setValidUntil,
    setIssuer,
    setRenewalDueDate,
    setOperationalNote,
    setConfirmed,
    setEvidenceState,
    setSupersedesId,
    setEditingRecordId,
    setGrantError,
  } = form;
  setEmployeeRecordId(record.employeeRecordId);
  setCapabilityId(record.capabilityId);
  setValidFrom(record.validFrom);
  setValidUntil(record.validUntil ?? '');
  setIssuer(record.issuer ?? '');
  setRenewalDueDate(record.renewalDueDate ?? '');
  setConfirmed(record.confirmationStatus === 'confirmed');
  setEvidenceState(record.evidenceState);
  setOperationalNote(record.operationalNote ?? '');
  setSupersedesId(null);
  setEditingRecordId(record.id);
  setGrantError(null);
}

/** Fills the grant form with a renewal of a certification entry. */
function renewRecordInForm(record: EmployeeCapabilityRecord, form: RecordFormSetters) {
  const {
    setEmployeeRecordId,
    setCapabilityId,
    setValidFrom,
    setValidUntil,
    setIssuer,
    setRenewalDueDate,
    setOperationalNote,
    setConfirmed,
    setEvidenceState,
    setSupersedesId,
    setEditingRecordId,
    setGrantError,
  } = form;
  setEmployeeRecordId(record.employeeRecordId);
  setCapabilityId(record.capabilityId);
  setValidFrom(getBusinessTodayIso());
  setValidUntil('');
  setIssuer(record.issuer ?? '');
  setRenewalDueDate('');
  setOperationalNote(record.operationalNote ?? '');
  setConfirmed(false);
  setEvidenceState('pending');
  setSupersedesId(record.id);
  setEditingRecordId(null);
  setGrantError(null);
}

const CONFIRMATION_FAILED = 'Die Bestätigung konnte nicht geändert werden.';

type RecordConfirmationToggle = Pick<
  QualificationManagementRecordActionsProps,
  'record' | 'recordList' | 'runAction' | 'settleRecord'
> & {
  showBanner: ReturnType<typeof useBanner>['showBanner'];
};

/** Flips the internal confirmation of an entry, echoed in the list until the server answers. */
async function toggleRecordConfirmation({
  record,
  recordList,
  runAction,
  settleRecord,
  showBanner,
}: RecordConfirmationToggle) {
  const confirmationStatus = record.confirmationStatus === 'confirmed' ? 'unconfirmed' : 'confirmed';
  recordList.update(record.id, { ...record, confirmationStatus });
  await runAction(`confirm:${record.id}`, async () => {
    try {
      const result = await updateEmployeeCapability({
        recordId: record.id,
        validFrom: record.validFrom,
        validUntil: record.validUntil,
        issuer: record.issuer,
        renewalDueDate: record.renewalDueDate,
        confirmationStatus,
        evidenceState: record.evidenceState,
        operationalNote: record.operationalNote,
      });
      if (!result.success) {
        recordList.revert(record.id, CONFIRMATION_FAILED, (message) =>
          showBanner({ variant: 'error', message }),
        );
        return;
      }
      showBanner({
        variant: 'success',
        message: 'Die Bestätigung wurde geändert.',
      });
      settleRecord(record.id);
    } catch {
      recordList.revert(record.id, CONFIRMATION_FAILED, (message) =>
        showBanner({ variant: 'error', message }),
      );
    }
  });
}

function QualificationManagementRecordActions({
  record,
  definition,
  isOptimistic,
  recordList,
  form,
  onOpenEditor,
  anyBusy,
  runAction,
  settleRecord,
}: QualificationManagementRecordActionsProps) {
  const { showBanner } = useBanner();

  return (
    <>
      <Button
        data-focus-key={editorFocusKey(record.id, 'edit')}
        variant="ghost"
        size="sm"
        disabled={anyBusy || isOptimistic}
        onClick={() => {
          editRecordInForm(record, form);
          onOpenEditor(record.id, 'edit');
        }}
      >
        Bearbeiten
      </Button>
      {definition.kind === 'certification' && (
        <>
          <Button
            variant="ghost"
            size="sm"
            disabled={anyBusy || isOptimistic}
            onClick={async () => {
              await toggleRecordConfirmation({ record, recordList, runAction, settleRecord, showBanner });
            }}
          >
            {record.confirmationStatus === 'confirmed' ? 'Bestätigung aufheben' : 'Bestätigen'}
          </Button>
          <Button
            data-focus-key={editorFocusKey(record.id, 'renew')}
            variant="outline"
            size="sm"
            disabled={anyBusy || isOptimistic}
            onClick={() => {
              renewRecordInForm(record, form);
              onOpenEditor(record.id, 'renew');
            }}
          >
            Erneuern
          </Button>
        </>
      )}
    </>
  );
}
