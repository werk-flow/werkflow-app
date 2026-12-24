'use client';

import { useState, type ReactElement } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-body';
import { Field } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import { linkInstalledEquipmentSource } from '@/lib/installed-equipment/actions';
import { equipmentActionForm, EquipmentActionReasonField, useChoiceRefusal } from './equipment-action-form';
import type { EquipmentActionDialogProps } from './use-equipment-detail-actions';
import { useEquipmentSourceOptions } from './use-equipment-source-options';

type SourceKind = 'job' | 'project' | 'document';

const KIND_LABELS: Record<SourceKind, string> = {
  job: 'Auftrag',
  project: 'Projekt',
  document: 'Dokument der Anlage',
};

/** The field that names the target; „der Anlage“ already stands beside it in „Art“. */
const TARGET_LABELS: Record<SourceKind, string> = { ...KIND_LABELS, document: 'Dokument' };

const MISSING_SOURCE: Record<SourceKind, string> = {
  job: 'Bitte wähle einen Auftrag.',
  project: 'Bitte wähle ein Projekt.',
  document: 'Bitte wähle ein Dokument.',
};

function SourceKindField({
  kind,
  onKindChange,
}: {
  kind: SourceKind;
  onKindChange: (kind: SourceKind) => void;
}): ReactElement {
  return (
    <Field density="form" label="Art" htmlFor="equipment-source-type">
      <Select value={kind} onValueChange={onKindChange}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(KIND_LABELS).map(([value, label]) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

type SourceWork = { type: 'job' | 'project'; id: string };
type SourceOptions = ReturnType<typeof useEquipmentSourceOptions>;

/** The exact option when one is chosen, otherwise the job or project itself. */
function sourceTarget(exactOption: SourceOptions['options'][number] | undefined, work: SourceWork | null) {
  return exactOption
    ? {
        targetType: exactOption.targetType,
        targetId: exactOption.targetId,
        ...(exactOption.documentVersionNumber !== undefined
          ? { documentVersionNumber: exactOption.documentVersionNumber }
          : {}),
      }
    : work
      ? { targetType: work.type, targetId: work.id }
      : null;
}

/** The chosen kind, work and exact source, their searches and the link submit. */
function useEquipmentSourceForm({
  actions,
  onOpenChange,
}: Pick<EquipmentActionDialogProps, 'actions' | 'onOpenChange'>) {
  const { item, reason, reasonError, perform, rejectInvalid, errorFor } = actions;
  const [kind, setKind] = useState<SourceKind>('job');
  const [workId, setWorkId] = useState('');
  const [exactValue, setExactValue] = useState('');
  const workSearch = useJobEntityOptions(
    {
      kind: kind === 'project' ? 'projects' : 'jobs',
      purpose: 'equipment-work',
      clientId: item.clientId,
      siteId: item.siteId,
    },
    kind !== 'document' && workId ? [workId] : [],
  );
  const work = kind !== 'document' && workId ? { type: kind, id: workId } : null;
  const exact = useEquipmentSourceOptions(item.id, work, kind === 'document' || work !== null);
  const exactOption = exact.options.find((option) => option.value === exactValue);
  const sourceError = (kind === 'document' ? exactOption : workId) ? undefined : MISSING_SOURCE[kind];

  const { choiceError, formError, watchChoice } = useChoiceRefusal(
    `${kind}:${workId}:${exactValue}`,
    errorFor('source'),
  );

  function submitSource(): void {
    if (rejectInvalid('source', { 'equipment-source': sourceError, 'equipment-source-reason': reasonError }))
      return;
    const target = sourceTarget(exactOption, work);
    if (!target) return;
    perform(
      'source',
      () =>
        watchChoice(
          linkInstalledEquipmentSource({
            equipmentId: item.id,
            expectedVersion: item.version,
            ...target,
            reason,
            idempotencyKey: crypto.randomUUID(),
          }),
        ),
      () => onOpenChange(false),
    );
  }

  function changeKind(value: SourceKind): void {
    setKind(value);
    setWorkId('');
    setExactValue('');
  }

  function changeWork(value: string): void {
    setWorkId(value);
    setExactValue('');
  }

  // The refusal is about what was sent: the exact version when one is chosen, otherwise the work itself.
  const exactRefused = work !== null && exactOption !== undefined;

  return {
    kind,
    changeKind,
    workId,
    changeWork,
    exactValue,
    setExactValue,
    workSearch,
    work,
    exact,
    sourceError,
    targetError: exactRefused ? undefined : choiceError,
    exactError: exactRefused ? choiceError : undefined,
    formError,
    submitSource,
  };
}

type SourceFieldProps = {
  source: ReturnType<typeof useEquipmentSourceForm>;
  error: string | undefined;
};

/** The equipment's document, or the job or project the source belongs to. */
function SourceTargetField({ source, error }: SourceFieldProps): ReactElement {
  const { kind, exact, workSearch } = source;
  return (
    <Field density="form" label={TARGET_LABELS[kind]} htmlFor="equipment-source" required error={error}>
      {kind === 'document' ? (
        <SearchableSelect
          key="document"
          value={source.exactValue}
          onChange={source.setExactValue}
          options={exact.options}
          loading={exact.loading}
          loadFailure={exact.loadFailure}
          placeholder="Dokument auswählen"
          searchPlaceholder="Dokument suchen…"
          emptyMessage="Noch keine Dokumente verknüpft"
        />
      ) : (
        <SearchableSelect
          key="work"
          value={source.workId}
          onChange={source.changeWork}
          options={workSearch.options}
          onSearchChange={workSearch.onSearchChange}
          loading={workSearch.loading}
          loadFailure={workSearch.loadFailure}
          onLoadMore={workSearch.onLoadMore}
          placeholder={kind === 'job' ? 'Auftrag auswählen' : 'Projekt auswählen'}
          searchPlaceholder={kind === 'job' ? 'Auftrag suchen…' : 'Projekt suchen…'}
          emptyMessage={
            kind === 'job'
              ? 'Kein Auftrag an diesem Einsatzort gefunden'
              : 'Kein Projekt an diesem Einsatzort gefunden'
          }
        />
      )}
    </Field>
  );
}

/** Optionally the exact Arbeitsnachweis or handover release of the chosen job or project. */
function SourceExactField({ source }: Pick<SourceFieldProps, 'source'>): ReactElement | null {
  const { work, exact } = source;
  if (!work) return null;
  const ownWorkLabel = work.type === 'project' ? 'Das Projekt selbst' : 'Der Auftrag selbst';
  return (
    <Field density="form" label="Genauer Stand" htmlFor="equipment-source-detail" error={source.exactError}>
      <SearchableSelect
        value={source.exactValue}
        onChange={source.setExactValue}
        options={exact.options}
        loading={exact.loading}
        loadFailure={exact.loadFailure}
        allowNone
        noneLabel={ownWorkLabel}
        placeholder={ownWorkLabel}
        searchPlaceholder="Nachweis suchen…"
        emptyMessage="Keine Arbeitsnachweise oder Übergaben vorhanden"
      />
    </Field>
  );
}

/**
 * Links an exact source to the equipment. A job or project is searched on the
 * server first; its Arbeitsnachweis revisions and handover releases are read
 * only once it is chosen. Documents are the equipment's own. Mount it per
 * opening, so every opening starts empty.
 */
export function EquipmentSourceDialog({
  open,
  onOpenChange,
  actions,
}: EquipmentActionDialogProps): ReactElement {
  const { attempted } = actions;
  const source = useEquipmentSourceForm({ actions, onOpenChange });

  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Herkunftsnachweis verknüpfen"
      size="form"
      description="Verknüpfe den genauen Auftrag, Arbeitsnachweis, freigegebenen Übergabestand oder die exakte Dokumentversion. Der Bezug wird unveränderlich in der Historie festgehalten."
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: equipmentActionForm({
          actions,
          scope: 'source',
          fields: (
            <>
              <FormPair>
                <SourceKindField kind={source.kind} onKindChange={source.changeKind} />
                <SourceTargetField
                  source={source}
                  error={(attempted === 'source' ? source.sourceError : undefined) ?? source.targetError}
                />
              </FormPair>
              <SourceExactField source={source} />
              <EquipmentActionReasonField
                actions={actions}
                scope="source"
                id="equipment-source-reason"
                label="Bedeutung des Nachweises"
                placeholder="z. B. Installation laut Übergabestand"
              />
            </>
          ),
          focusField: 'equipment-source',
          submitLabel: 'Verknüpfen',
          error: source.formError,
          onSubmit: source.submitSource,
        }),
      }}
    />
  );
}
