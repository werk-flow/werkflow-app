'use client';

import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import type { PositionForm } from '@/lib/offers/content-form';
import { TextBlockPicker } from '../textbausteine/text-block-picker';

/** A Position's Beschreibung, and „Textbaustein einfügen“ beside it. */
export function PositionDescriptionField({
  id,
  label,
  position,
  onChange,
  disabled,
}: {
  id: string;
  /** The Position as its list names it, „Position 1.2“ or „Text“. */
  label: string;
  position: PositionForm;
  onChange: (position: PositionForm) => void;
  disabled: boolean;
}) {
  const pickerId = `${id}-text-block`;
  const pickerLabel = `Textbaustein in die Beschreibung von ${label} einfügen`;
  return (
    <div className="min-w-0 space-y-2">
      <Field density="form" label="Beschreibung" htmlFor={id}>
        <Textarea
          value={position.description}
          onChange={(event) => onChange({ ...position, description: event.target.value })}
          maxLength={4000}
          rows={2}
          disabled={disabled}
        />
      </Field>
      <Field density="form" label={pickerLabel} htmlFor={pickerId} hideLabel className="grid-cols-1">
        <TextBlockPicker
          kind="position"
          id={pickerId}
          label={pickerLabel}
          current={position.description}
          onInsert={(description) => onChange({ ...position, description })}
          disabled={disabled}
        />
      </Field>
    </div>
  );
}
