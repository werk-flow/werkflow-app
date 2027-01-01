'use client';

import { useRouter } from 'next/navigation';

import { Section } from '@/components/shared/section';
import { MetadataSaveError, MetadataSection, type MetadataField } from '@/components/shared/metadata-section';
import { updatePersonnelMasterData, type PersonnelMasterDataPatch } from '@/lib/personnel/actions';
import type { EmployeeRecord } from '@/lib/personnel/types';
import { CHANGED_MEANWHILE, describeFailure } from '@werkflow/copy/action-messages';
import { formatGermanDate } from '@/lib/utils';

const SAVE_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  stale_version: CHANGED_MEANWHILE,
  number_taken: 'Diese Personalnummer ist in der Organisation bereits vergeben.',
  exit_before_entry: 'Das Austrittsdatum darf nicht vor dem Eintrittsdatum liegen.',
  invalid_date: 'Bitte gib ein gültiges Datum ein.',
  name_managed_by_profile: 'Der Name wird über das Profil des Mitarbeiters verwaltet.',
  record_not_found: 'Die Personalakte wurde nicht gefunden.',
};

type SaveMasterDataField = (key: keyof PersonnelMasterDataPatch) => (newValue: string) => Promise<void>;

/** Builds one text or date field of the Personalien; editable only when the caller may edit. */
function masterDataFieldBuilders(canEdit: boolean, saveField: SaveMasterDataField) {
  const textField = (
    label: string,
    key: keyof PersonnelMasterDataPatch,
    value: string | null,
    options?: { placeholder?: string },
  ): MetadataField => ({
    label,
    value: value || '—',
    editableConfig: canEdit
      ? {
          type: 'text',
          currentValue: value ?? '',
          savesAsOpened: true,
          onSave: saveField(key),
          placeholder: options?.placeholder,
          nullable: true,
        }
      : undefined,
  });

  const dateField = (
    label: string,
    key: keyof PersonnelMasterDataPatch,
    value: string | null,
  ): MetadataField => ({
    label,
    value: formatGermanDate(value, { empty: '—' }),
    editableConfig: canEdit
      ? {
          type: 'date',
          currentValue: value ?? '',
          savesAsOpened: true,
          onSave: saveField(key),
          nullable: true,
        }
      : undefined,
  });

  return { textField, dateField };
}

interface PersonalienSectionProps {
  record: EmployeeRecord;
  canEdit: boolean;
}

export function PersonalienSection({ record, canEdit }: PersonalienSectionProps) {
  const router = useRouter();

  const saveField = (key: keyof PersonnelMasterDataPatch) => {
    return async (newValue: string) => {
      const result = await updatePersonnelMasterData(
        record.id,
        { [key]: newValue.trim() || null },
        { [key]: record[key] },
      );
      if (!result.success) {
        if (result.error === 'stale_version') router.refresh();
        throw new MetadataSaveError(
          describeFailure(
            result.error ?? '',
            SAVE_ERROR_MESSAGES,
            'Die Änderung konnte nicht gespeichert werden.',
          ),
        );
      }
      router.refresh();
    };
  };

  const { textField, dateField } = masterDataFieldBuilders(canEdit, saveField);

  const fields: MetadataField[] = [
    {
      shortLabel: 'Personalnr.',
      ...textField('Personalnummer', 'employeeNumber', record.employeeNumber, {
        placeholder: 'z. B. MA-001',
      }),
    },
  ];

  // For linked records the profile name is authoritative; only records without
  // login carry their own name fields.
  if (!record.userId) {
    fields.push(
      textField('Vorname', 'firstName', record.firstName),
      textField('Nachname', 'lastName', record.lastName),
    );
  }

  fields.push(
    textField('Telefon', 'phone', record.phone),
    textField('Private E-Mail', 'privateEmail', record.privateEmail),
    textField('Straße', 'street', record.street),
    textField('PLZ', 'postalCode', record.postalCode),
    textField('Ort', 'city', record.city),
    textField('Notfallkontakt', 'emergencyContactName', record.emergencyContactName, { placeholder: 'Name' }),
    textField('Notfallkontakt Telefon', 'emergencyContactPhone', record.emergencyContactPhone),
    { shortLabel: 'Eintritt', ...dateField('Eintrittsdatum', 'entryDate', record.entryDate) },
    { shortLabel: 'Austritt', ...dateField('Austrittsdatum', 'exitDate', record.exitDate) },
    {
      label: 'Notizen',
      value: <span className="whitespace-pre-wrap">{record.notes || '—'}</span>,
      editableConfig: canEdit
        ? {
            type: 'textarea',
            currentValue: record.notes ?? '',
            savesAsOpened: true,
            onSave: saveField('notes'),
            nullable: true,
          }
        : undefined,
    },
  );

  return (
    <Section
      density="fact"
      title="Personalien"
      state={{
        kind: 'ready',
        content: <MetadataSection variant="compact" fields={fields} isEditable={canEdit} />,
      }}
    />
  );
}
