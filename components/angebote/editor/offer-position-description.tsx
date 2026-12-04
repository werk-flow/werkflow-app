'use client';

import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import type { PositionForm } from '@/lib/offers/content-form';
import { TextBlockPicker } from '../textbausteine/text-block-picker';

/** A Position's Beschreibung, and „Textbaustein einfügen“ beside it except for a Nachlass or Zuschlag. */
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
  return (
    <div className="space-y-2">
      <Field label="Beschreibung" htmlFor={id}>
        <Textarea
          value={position.description}
          onChange={(event) => onChange({ ...position, description: event.target.value })}
          maxLength={4000}
          rows={2}
          disabled={disabled}
        />
      </Field>
      {position.kind !== 'adjustment' && (
        <TextBlockPicker
          kind="position"
          id={`${id}-text-block`}
          label={`Textbaustein in die Beschreibung von ${label} einfügen`}
          current={position.description}
          onInsert={(description) => onChange({ ...position, description })}
          disabled={disabled}
        />
      )}
    </div>
  );
}
