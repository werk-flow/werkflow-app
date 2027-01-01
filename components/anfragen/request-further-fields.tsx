'use client';

import { FormPair } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { REQUEST_SOURCE_LABELS, REQUEST_SOURCE_ORDER } from '@/lib/requests/types';
import type { CreateRequestForm } from './use-create-request-form';

interface RequestFurtherFieldsProps {
  /** `request` in the create dialog, `edit-request` in the edit dialog. */
  idPrefix: 'request' | 'edit-request';
  assigneeLabel?: string | undefined;
  assignees: Array<{ userId: string; name: string }>;
  form: Pick<
    CreateRequestForm,
    | 'details'
    | 'setDetails'
    | 'source'
    | 'setSource'
    | 'requestNumber'
    | 'handleRequestNumberChange'
    | 'assignedTo'
    | 'setAssignedTo'
    | 'isLoading'
  >;
}

/** Details, intake channel, request number and the responsible person of the create and edit dialogs. */
export function RequestFurtherFields({
  idPrefix,
  assignees,
  assigneeLabel,
  form,
}: RequestFurtherFieldsProps) {
  const {
    details,
    setDetails,
    source,
    setSource,
    requestNumber,
    handleRequestNumberChange,
    assignedTo,
    setAssignedTo,
    isLoading,
  } = form;

  return (
    <>
      <Field density="form" label="Details" htmlFor={`${idPrefix}-details`}>
        <Textarea
          placeholder="Weitere Angaben aus dem Gespräch…"
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          disabled={isLoading}
        />
      </Field>

      <FormPair>
        <Field density="form" label="Eingang über" htmlFor={`${idPrefix}-source`}>
          <Select
            value={source}
            onValueChange={(value) => {
              const nextSource = REQUEST_SOURCE_ORDER.find((candidate) => candidate === value);
              if (nextSource) setSource(nextSource);
            }}
            disabled={isLoading}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {REQUEST_SOURCE_ORDER.map((value) => (
                <SelectItem key={value} value={value}>
                  {REQUEST_SOURCE_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field density="form" label="Anfragenummer" htmlFor={`${idPrefix}-number`}>
          <Input
            placeholder="ANF-2026-001"
            value={requestNumber}
            onChange={(event) => handleRequestNumberChange(event.target.value)}
            disabled={isLoading}
          />
        </Field>
      </FormPair>

      <Field density="form" label="Zuständig" htmlFor={`${idPrefix}-assignee`}>
        <SearchableSelect
          options={assignees.map((assignee) => ({
            value: assignee.userId,
            label: assignee.name,
          }))}
          value={assignedTo}
          readOnlyLabel={assigneeLabel}
          onChange={setAssignedTo}
          placeholder="Niemand zuständig"
          searchPlaceholder="Mitarbeiter suchen…"
          emptyMessage="Kein Mitarbeiter gefunden"
          allowNone
          noneLabel="Niemand zuständig"
          disabled={isLoading}
        />
      </Field>
    </>
  );
}
