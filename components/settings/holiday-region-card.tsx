'use client';

import { describeFailure } from '@werkflow/copy/action-messages';
import { useState } from 'react';

import {
  HOLIDAY_FIELD,
  HOLIDAY_GROUP,
  HOLIDAY_READ_GROUP,
  HOLIDAY_SUBMIT,
  HolidayRegionFrame,
} from '@/components/settings/time-settings-parts';
import { useConfirmedValue } from '@/components/settings/use-saved-values';
import type { FormGroupProps } from '@/components/shared/form-body';
import { NOTHING_TO_SAVE } from '@/lib/settings/save-answers';
import { useBanner } from '@/components/ui/banner';
import { Field } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useServerAction } from '@/hooks/use-server-action';
import { setHolidayRegion } from '@/lib/org/calendar-actions';
import { HOLIDAY_REGIONS, HOLIDAY_REGION_LABELS, isHolidayRegion } from '@/lib/personnel/holidays';

const REGION_ERROR_MESSAGES = {
  not_authorized: 'Nur der Admin kann den Feiertagskalender ändern.',
  invalid_region: 'Bitte wähle ein gültiges Bundesland aus.',
  org_not_found: 'Die aktive Organisation konnte nicht gefunden werden.',
  update_failed: 'Der Feiertagskalender konnte nicht gespeichert werden.',
} satisfies Record<string, string>;

const NO_REGION_VALUE = 'none';

function HolidayRegionField({
  disabled,
  selectedRegion,
  onChange,
}: {
  disabled: boolean;
  selectedRegion: string;
  onChange: (region: string) => void;
}) {
  return (
    <Field
      density="form"
      label={HOLIDAY_FIELD.label}
      description={HOLIDAY_FIELD.description}
      htmlFor="holiday-region"
    >
      <SearchableSelect
        disabled={disabled}
        options={[
          { value: NO_REGION_VALUE, label: 'Kein Feiertagskalender' },
          ...HOLIDAY_REGIONS.map((region) => ({
            value: region,
            label: HOLIDAY_REGION_LABELS[region],
          })),
        ]}
        value={selectedRegion}
        onChange={onChange}
        placeholder="Bitte wählen"
        searchPlaceholder="Bundesland suchen …"
        emptyMessage="Kein Bundesland gefunden"
      />
    </Field>
  );
}

/** The federal state whose holidays lower the target hours: the Admin's form, Büro's value to read. */
export function useHolidayRegionGroup({
  read,
  canEdit,
}: {
  read: { holidayRegion: string | null };
  canEdit: boolean;
}): FormGroupProps<typeof HOLIDAY_GROUP.id> {
  const { showBanner } = useBanner();
  const { holidayRegion } = read;
  const { saved: savedRegion, confirm } = useConfirmedValue<string>(
    read,
    holidayRegion && isHolidayRegion(holidayRegion) ? holidayRegion : NO_REGION_VALUE,
  );
  // Null while the field is untouched: it then shows the saved region, also one another admin saved meanwhile.
  const [choice, setChoice] = useState<string | null>(null);
  if (choice === savedRegion) setChoice(null);
  const selectedRegion = choice ?? savedRegion;
  const [failure, setFailure] = useState<string | null>(null);
  const { run, isPending } = useServerAction(setHolidayRegion);

  const submit = async () => {
    setFailure(null);
    if (selectedRegion === savedRegion) {
      showBanner(NOTHING_TO_SAVE);
      return;
    }
    try {
      const result = await run(selectedRegion === NO_REGION_VALUE ? null : selectedRegion);
      if (!result.success) {
        setFailure(describeFailure(result.error, REGION_ERROR_MESSAGES, REGION_ERROR_MESSAGES.update_failed));
        return;
      }
      confirm(selectedRegion);
      setChoice(null);
      showBanner({ message: 'Der Feiertagskalender wurde gespeichert.', variant: 'success' });
    } catch {
      setFailure(REGION_ERROR_MESSAGES.update_failed);
    }
  };

  const fields = (
    <HolidayRegionFrame
      canEdit={canEdit}
      field={
        <HolidayRegionField
          disabled={!canEdit || isPending}
          selectedRegion={selectedRegion}
          onChange={setChoice}
        />
      }
    />
  );
  if (!canEdit) return { ...HOLIDAY_READ_GROUP, state: { kind: 'read', content: fields } };
  return {
    ...HOLIDAY_GROUP,
    state: {
      kind: 'ready',
      sections: [{ fields }],
      submit: { ...HOLIDAY_SUBMIT, pending: isPending, pendingLabel: 'Speichert…' },
      error: failure,
      onSubmit: () => void submit(),
    },
  };
}
