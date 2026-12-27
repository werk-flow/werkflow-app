'use client';

import { useEffect, useRef } from 'react';

import { personName } from '@/components/settings/responsibility-display';
import { SettingsCheckboxGroup } from '@/components/settings/settings-checkbox-group';
import { SettingsCheckboxRow } from '@/components/settings/settings-checkbox-row';
import { Field } from '@/components/ui/field';
import { ListCheckbox } from '@/components/ui/list-checkbox';
import type { ResponsibilityPreview } from '@/lib/responsibilities/actions';
import {
  orderByPersonName,
  formatResponsibilityPersonName,
  type OrganizationResponsibility,
  type ResponsibilityPerson,
} from '@/lib/responsibilities/types';
import { ROLE_LABELS } from '@/lib/roles';
import { formatGermanDate } from '@/lib/utils';

export function ResponsibilityHolderChecklist({
  responsibility,
  people,
  selectedIds,
  error,
  onToggle,
}: {
  responsibility: OrganizationResponsibility;
  people: ResponsibilityPerson[];
  selectedIds: string[];
  error: string | null;
  onToggle: (employeeRecordId: string, nextChecked: boolean | 'indeterminate') => void;
}) {
  return (
    <Field density="form" label="Personen auswählen" htmlFor={`${responsibility}-people`} error={error}>
      <SettingsCheckboxGroup>
        {people.map((person) => (
          <SettingsCheckboxRow
            key={person.employeeRecordId}
            label={
              <>
                {formatResponsibilityPersonName(person)}{' '}
                <span className="text-muted-foreground">· {ROLE_LABELS[person.role]}</span>
              </>
            }
            checkbox={
              <ListCheckbox
                checked={selectedIds.includes(person.employeeRecordId)}
                onCheckedChange={(nextChecked) => onToggle(person.employeeRecordId, nextChecked)}
              />
            }
          />
        ))}
      </SettingsCheckboxGroup>
    </Field>
  );
}

/** Who gains and who loses the responsibility once the shown change is confirmed. */
export function ResponsibilityEffectPreview({
  preview,
  people,
}: {
  preview: ResponsibilityPreview;
  people: ResponsibilityPerson[];
}) {
  const effect = useRef<HTMLDivElement>(null);
  // The button below now confirms: a long list of people must not leave the effect out of sight.
  useEffect(() => {
    effect.current?.scrollIntoView({ block: 'nearest' });
  }, [preview]);
  return (
    <div ref={effect} data-testid="effective-access-preview" className="space-y-3 text-action">
      <p className="text-muted-foreground wrap-anywhere">
        {formatGermanDate(preview.businessDate)} · erst nach Bestätigung
      </p>
      <PreviewNames
        label="Erhält Zugriff"
        testId="preview-gained"
        ids={preview.gainedHolderIds}
        people={people}
        emptyLabel="Niemand zusätzlich"
      />
      <PreviewNames
        label="Verliert Zugriff"
        testId="preview-lost"
        ids={preview.lostHolderIds}
        people={people}
        emptyLabel="Niemand"
      />
      <PreviewNames
        label="Danach verantwortlich"
        testId="preview-effective"
        ids={preview.effectiveHolderIds}
        people={people}
      />
    </div>
  );
}

function PreviewNames({
  label,
  testId,
  ids,
  people,
  emptyLabel = 'Niemand',
}: {
  label: string;
  testId: string;
  ids: string[];
  people: ResponsibilityPerson[];
  emptyLabel?: string;
}) {
  return (
    <div data-testid={testId}>
      <p className="font-medium">{label}</p>
      <p className="text-muted-foreground wrap-anywhere">
        {ids.length > 0
          ? orderByPersonName(
              ids.map((employeeRecordId) => ({ employeeRecordId })),
              people,
            )
              .map(({ employeeRecordId }) => personName(people, employeeRecordId))
              .join(', ')
          : emptyLabel}
      </p>
    </div>
  );
}
