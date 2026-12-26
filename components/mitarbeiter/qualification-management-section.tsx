'use client';

import { useMemo, type ComponentProps, type ReactNode } from 'react';
import { InlineGrantSkeleton } from '@/components/loading-states/mitarbeiter-content-skeleton';
import { useHydrated } from '@/hooks/use-hydrated';
import { useMediaQuery } from '@/hooks/use-media-query';
import type { DirectoryFilters } from './directory-filters';
import { useRouter } from 'next/navigation';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { QUALIFICATION_RECORD_PLACEMENT } from './list-placements';
import type { EmployeeCapabilityRecord, QualificationWorkspace } from '@/lib/qualifications/types';

import { ManagementFormColumn } from './management-row';
import { QualificationManagementApprenticeWarning } from './qualification-management-apprentice-warning';
import {
  QualificationManagementDefinitionForm,
  QualificationManagementDefinitionList,
} from './qualification-management-definitions';
import { getCapabilityLabel, QualificationManagementGrantForm } from './qualification-management-grant-form';
import { QualificationManagementRecordList } from './qualification-management-records';
import { useQualificationManagementEditorFocus } from './use-qualification-management-editor-focus';
import { useQualificationManagementGrantForm } from './use-qualification-management-grant-form';

const getCapabilityRecordId = (record: EmployeeCapabilityRecord) => record.id;

/** The lookups and picker options the section reads from the workspace. */
function useQualificationManagementLookups(
  capabilities: QualificationWorkspace['capabilities'],
  employees: QualificationWorkspace['employees'],
) {
  const definitionById = useMemo(
    () => new Map(capabilities.map((capability) => [capability.id, capability])),
    [capabilities],
  );
  const employeeById = useMemo(
    () => new Map(employees.map((employee) => [employee.employeeRecordId, employee])),
    [employees],
  );
  const activeCapabilities = capabilities.filter((capability) => !capability.retiredAt);

  const employeeOptions = useMemo(
    () =>
      employees.map((employee) => ({
        value: employee.employeeRecordId,
        label: employee.displayName,
      })),
    [employees],
  );
  const capabilityOptions = useMemo(
    () =>
      activeCapabilities.map((capability) => ({
        value: capability.id,
        label: getCapabilityLabel(capability),
      })),
    [activeCapabilities],
  );

  return { definitionById, employeeById, activeCapabilities, employeeOptions, capabilityOptions };
}

/**
 * A saved or toggled entry shows in the first frame; a refusal restores the
 * confirmed list. The echo ends when the refreshed entries arrive.
 */
function useCurrentRecordList(employeeCapabilities: QualificationWorkspace['employeeCapabilities']) {
  const currentRecords = useMemo(
    () => employeeCapabilities.filter((record) => !record.supersededAt),
    [employeeCapabilities],
  );
  return useOptimisticList({
    items: currentRecords,
    getId: getCapabilityRecordId,
    placement: QUALIFICATION_RECORD_PLACEMENT,
  });
}

function QualificationManagementVocabulary({
  activeCapabilities,
  saving,
  miss,
  ...actions
}: ComponentProps<typeof QualificationManagementDefinitionList> & { saving: boolean; miss: ReactNode }) {
  return (
    <>
      <ManagementFormColumn>
        <QualificationManagementDefinitionForm saving={saving} {...actions} />
      </ManagementFormColumn>
      <div className="mt-4">
        {!activeCapabilities.length && miss ? null : (
          <QualificationManagementDefinitionList activeCapabilities={activeCapabilities} {...actions} />
        )}
      </div>
    </>
  );
}

type QualificationManagementSlots = Record<
  'vocabulary' | 'grant' | 'results' | 'apprenticeWarning',
  ReactNode
>;

/** Where the parts of the tab stand. The section below owns their state, so a part can move without it. */
function QualificationManagementLayout({
  vocabulary,
  grant,
  results,
  apprenticeWarning,
  frame,
}: QualificationManagementSlots & { frame: DirectoryFrame | undefined }) {
  // The server puts the form in the wide pane. Reserve its inline space
  // on small screens until the browser knows which position to use.
  const hydrated = useHydrated();
  const wide = !useMediaQuery('(width < 96rem)') && frame;
  const content = (
    <div>
      {vocabulary}
      {frame && !hydrated && <InlineGrantSkeleton />}
      {!wide && (
        <div className="not-first:mt-7.5">
          <ManagementFormColumn>{grant}</ManagementFormColumn>
        </div>
      )}
      <div className="not-first:mt-7.5">{results}</div>
      <div className="not-first:mt-7.5">
        <ManagementFormColumn>{apprenticeWarning}</ManagementFormColumn>
      </div>
    </div>
  );
  return frame ? frame(content, wide ? <>{grant}</> : undefined) : content;
}
type DirectoryFrame = (content: ReactNode, grant?: React.ReactElement) => ReactNode;

export function QualificationManagementSection({
  filters,
  frame,
  ...workspace
}: Pick<
  QualificationWorkspace,
  'capabilities' | 'employeeCapabilities' | 'employees' | 'apprenticeWarningEnabled' | 'isAdmin'
> & { filters?: DirectoryFilters; frame?: DirectoryFrame }) {
  const { capabilities, employeeCapabilities, employees, apprenticeWarningEnabled, isAdmin } = workspace;
  const router = useRouter();
  const busy = useBusyIds();

  const { definitionById, employeeById, activeCapabilities, employeeOptions, capabilityOptions } =
    useQualificationManagementLookups(capabilities, employees);

  const refresh = () => router.refresh();

  const recordList = useCurrentRecordList(employeeCapabilities);
  const settleRecord = (recordId: string) => {
    recordList.settle(recordId);
    refresh();
  };

  const grantForm = useQualificationManagementGrantForm({
    definitionById,
    recordList,
    settleRecord,
    runAction: busy.run,
  });

  const openEditor = useQualificationManagementEditorFocus({
    records: recordList.items,
    editing: grantForm.isRecordIdentityLocked,
    anyBusy: busy.anyBusy,
  });

  const actions = { anyBusy: busy.anyBusy, runAction: busy.run };

  const matches = (definition: QualificationWorkspace['capabilities'][number], name?: string) =>
    !filters ||
    ((!filters.query.value || definition.kind === filters.query.value) &&
      filters.matches(definition.name, name));
  return (
    <QualificationManagementLayout
      frame={frame}
      vocabulary={
        <QualificationManagementVocabulary
          activeCapabilities={activeCapabilities.filter((item) => matches(item))}
          miss={filters?.miss}
          saving={busy.isBusy('create-definition')}
          {...actions}
          refresh={refresh}
        />
      }
      grant={
        <QualificationManagementGrantForm
          form={grantForm}
          employeeOptions={employeeOptions}
          capabilityOptions={capabilityOptions}
          saving={busy.isBusy('save-record')}
          anyBusy={busy.anyBusy}
        />
      }
      results={
        <QualificationManagementRecordList
          recordList={recordList}
          matches={matches}
          miss={filters?.miss}
          definitionById={definitionById}
          employeeById={employeeById}
          form={grantForm}
          onOpenEditor={openEditor}
          {...actions}
          settleRecord={settleRecord}
        />
      }
      apprenticeWarning={
        <QualificationManagementApprenticeWarning
          apprenticeWarningEnabled={apprenticeWarningEnabled}
          isAdmin={isAdmin}
          {...actions}
          refresh={refresh}
        />
      }
    />
  );
}
