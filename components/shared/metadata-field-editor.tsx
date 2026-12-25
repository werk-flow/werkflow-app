'use client';

import { DatePicker } from '@/components/ui/date-picker';
import { DurationHoursInput } from '@/components/ui/duration-hours-input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TimeInput } from '@/components/ui/time-input';
import type { MetadataFieldConfig, MetadataFieldEditorProps } from '@/components/shared/metadata-section';
import { focusLateArrival } from '@/lib/ui/focus-on-mount';
import { toLocalDateString } from '@/lib/utils';

/**
 * The controls of a MetadataSection field that are more than a text input. The section
 * downloads this module when someone is about to edit, so facts that are only read never pay for it.
 */
export function MetadataFieldEditor({
  config,
  editValue,
  hasChanges,
  isPending,
  onEditValueChange,
  onSave,
  onCancel,
}: { config: MetadataFieldConfig } & MetadataFieldEditorProps) {
  switch (config.type) {
    case 'date':
      return (
        <DatePicker
          value={editValue ? new Date(editValue) : undefined}
          onChange={(date) => onEditValueChange(date ? toLocalDateString(date) : '')}
          disabled={isPending}
        />
      );
    case 'time':
      return (
        <TimeInput
          value={editValue}
          onChange={onEditValueChange}
          disabled={isPending}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && hasChanges) {
              e.preventDefault();
              onSave();
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              onCancel();
            }
          }}
        />
      );
    case 'duration':
      return (
        <DurationHoursInput
          ref={focusLateArrival}
          value={editValue}
          onChange={onEditValueChange}
          placeholder={config.placeholder}
          disabled={isPending}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && hasChanges) onSave();
            if (e.key === 'Escape') onCancel();
          }}
        />
      );
    case 'select':
      // Registry rule: entity-sized lists get search; short fixed
      // enums keep the plain select, which itself throws in
      // development at ten or more options.
      return (config.options?.length ?? 0) > 8 ? (
        <SearchableSelect
          options={config.options ?? []}
          value={editValue}
          onChange={onEditValueChange}
          disabled={isPending}
        />
      ) : (
        <Select value={editValue} onValueChange={onEditValueChange} disabled={isPending}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {config.options?.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    case 'text':
    case 'textarea':
      // The section draws both itself.
      return null;
  }
}
