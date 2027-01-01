import { useState, type ReactElement } from 'react';

import { CreateJobPlanningFields } from '@/components/auftraege/forms/create-job-form-sections';
import { useCreateJobPlanning } from '@/components/auftraege/forms/use-create-job-planning';
import { DatePicker } from '@/components/ui/date-picker';
import { DurationHoursInput } from '@/components/ui/duration-hours-input';
import { Field, type FieldProps } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { MonthPicker } from '@/components/ui/month-picker';
import { QuantityStepper } from '@/components/ui/quantity-stepper';
import { RadioGroup } from '@/components/ui/radio-group';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { TimeInput } from '@/components/ui/time-input';

const noop = (): void => undefined;

const CONTROLS: Record<string, ReactElement> = {
  Text: <Input />,
  Notiz: <Textarea />,
  Auswahl: (
    <Select>
      <SelectTrigger>
        <SelectValue placeholder="Auswählen" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="one">Eins</SelectItem>
      </SelectContent>
    </Select>
  ),
  Suchauswahl: <SearchableSelect options={[]} value="" onChange={noop} />,
  Datum: <DatePicker value={undefined} onChange={noop} />,
  Uhrzeit: <TimeInput value="" onChange={noop} />,
  Dauer: <DurationHoursInput value="" onChange={noop} />,
  Menge: <QuantityStepper value="1" onChange={noop} />,
  Monat: <MonthPicker value="2026-12" onChange={noop} />,
};

/** Every kind of field with a refused value, in the form layout and outside it. */
export function InvalidFieldsFixture(): ReactElement {
  const layouts: Array<[string, Pick<FieldProps, 'density'>]> = [
    ['Formular', { density: 'form' }],
    ['Kompakt', {}],
  ];
  return (
    <>
      {layouts.map(([name, layout]) => (
        <section key={name} aria-label={`Abgelehnte Felder ${name}`} className="grid gap-4 p-4">
          {Object.entries(CONTROLS).map(([label, control]) => (
            <Field key={label} label={label} {...layout} error="Prüfe die Angabe.">
              {control}
            </Field>
          ))}
        </section>
      ))}
    </>
  );
}

export function FormPartsFixture(): ReactElement {
  const planning = useCreateJobPlanning({
    defaultDate: undefined,
    defaultTime: undefined,
    defaultDurationHours: '2',
    defaultEmployeeIds: ['a', 'b'],
    isActive: true,
    onDraftChange: undefined,
  });
  const [note, setNote] = useState('');
  return (
    <section aria-label="Formularteile" className="grid gap-4 p-4">
      <div className="w-40">
        <Field density="form" label="Ein langer Name, der in zwei Zeilen umbricht">
          <Input />
        </Field>
      </div>
      <Field label="Hinweis">
        <Textarea value={note} maxLength={40} onChange={(event) => setNote(event.target.value)} />
      </Field>
      {['', 'niedrig'].map((value) => (
        <Field key={value} label={value ? 'Gesperrte Auswahl' : 'Ohne Auswahl'}>
          <RadioGroup<string>
            options={[
              { value: 'niedrig', label: 'Niedrig', disabled: true },
              { value: 'mittel', label: 'Mittel' },
              { value: 'hoch', label: 'Hoch' },
            ]}
            value={value}
            onChange={noop}
          />
        </Field>
      ))}
      <CreateJobPlanningFields
        form={{
          ...planning,
          formDisabled: false,
          projectSelectionDisabled: false,
          setAssignmentTeamSourceId: noop,
        }}
        members={[]}
        onTeamExpansionPendingChange={noop}
      />
    </section>
  );
}
