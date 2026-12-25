// check:changed scans components/ui/**
import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { RadioGroup } from '@/components/ui/radio-group';
import { Field } from '@/components/ui/field';
import { DurationHoursInput } from '@/components/ui/duration-hours-input';
import { QuantityStepper } from '@/components/ui/quantity-stepper';
import { TimeInput } from '@/components/ui/time-input';
import { DatePicker } from '@/components/ui/date-picker';
import { Select, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect, SearchableMultiSelect } from '@/components/ui/searchable-select';

describe('registered control accessibility', () => {
  for (const [name, control] of [
    [
      'single',
      <SearchableSelect
        key="single"
        options={[]}
        value=""
        onChange={() => undefined}
        readOnly
        ariaLabel="Eigener Name"
      />,
    ],
    [
      'multiple',
      <SearchableMultiSelect
        key="multiple"
        options={[]}
        selectedIds={[]}
        onSelectionChange={() => undefined}
        readOnly
        ariaLabel="Eigener Name"
      />,
    ],
  ] as const) {
    test(`${name} read-only explicit accessible name overrides its Field label`, () => {
      const html = renderToStaticMarkup(
        <Field label="Feldname" htmlFor="read-only-choice">
          {control}
        </Field>,
      );
      expect(html).toContain('aria-label="Eigener Name"');
      expect(html).not.toContain('aria-labelledby="read-only-choice-label"');
    });
  }
  for (const [value, target] of [
    ['', 'mittel'],
    ['niedrig', 'mittel'],
    ['hoch', 'hoch'],
  ] as const) {
    test(`a required radio field with value "${value}" targets the selected or first enabled choice`, () => {
      const html = renderToStaticMarkup(
        <Field label="Priorität" htmlFor="priority" required error="Wähle die Priorität.">
          <RadioGroup<string>
            options={[
              { value: 'niedrig', label: 'Niedrig', disabled: true },
              { value: 'mittel', label: 'Mittel' },
              { value: 'hoch', label: 'Hoch' },
            ]}
            value={value}
            onChange={() => undefined}
          />
        </Field>,
      );
      const controls = html.match(/<input[^>]* id="priority"[^>]*>/g) ?? [];
      expect(controls).toHaveLength(1);
      expect(controls[0]).toContain(`value="${target}"`);
      expect(controls[0]).not.toContain('disabled=');
    });
  }
  test('a fixed enum announces required state inherited from Field', () => {
    const html = renderToStaticMarkup(
      <Field label="Priorität" required>
        <Select>
          <SelectTrigger>
            <SelectValue placeholder="Auswählen" />
          </SelectTrigger>
        </Select>
      </Field>,
    );
    expect(html).toContain('aria-required="true"');
  });
  test('a form label keeps „(optional)“ in its name and draws it as secondary text', () => {
    const form = renderToStaticMarkup(
      <Field density="form" label="Notiz (optional)" htmlFor="note">
        <input id="note" />
      </Field>,
    );
    expect(form).toContain('Notiz<span class="font-normal text-muted-foreground"> (optional)</span>');
    const compact = renderToStaticMarkup(
      <Field label="Notiz (optional)" htmlFor="note">
        <input id="note" />
      </Field>,
    );
    expect(compact).toContain('<span>Notiz (optional)</span>');
  });
  for (const [name, control] of [
    [
      'quantity',
      <Field key="quantity" density="form" label="Intervall" htmlFor="interval" error="Bitte prüfen" required>
        <QuantityStepper value="1" min={1} unitLabel="Monate" onChange={() => undefined} />
      </Field>,
    ],
    [
      'duration',
      <Field key="duration" density="form" label="Dauer" htmlFor="interval" error="Bitte prüfen" required>
        <DurationHoursInput value="1" onChange={() => undefined} />
      </Field>,
    ],
  ] as const) {
    test(`a ${name} in a form is one framed input that carries its Field's id and error`, () => {
      const html = renderToStaticMarkup(control);
      const inputs = html.match(/<input[^>]*>/g) ?? [];
      expect(inputs).toHaveLength(1);
      for (const attribute of [
        'id="interval"',
        'aria-describedby="interval-error"',
        'aria-invalid="true"',
        'aria-required="true"',
      ])
        expect(inputs[0]).toContain(attribute);
      expect(inputs[0]).toContain('value="1"');
      // Only the quantity stands at its lower limit.
      expect(html.match(/<button[^>]* disabled=""/g) ?? []).toHaveLength(name === 'quantity' ? 1 : 0);
    });
  }
  test('an empty quantity in a form shows a 0 it does not hold', () => {
    const html = renderToStaticMarkup(
      <Field density="form" label="Menge" htmlFor="amount" required>
        <QuantityStepper value="" unitLabel="Stück" onChange={() => undefined} />
      </Field>,
    );
    const input = html.match(/<input[^>]*>/)?.[0];
    expect(input).toContain('placeholder="0"');
    expect(input).toContain('value=""');
  });
  for (const [name, control] of [
    ['time', <TimeInput key="time" value="08:00" disabled onChange={() => undefined} />],
    ['date', <DatePicker key="date" value={undefined} disabled onChange={() => undefined} />],
  ] as const) {
    test(`a ${name} in a form is framed like the form's other fields when locked or wrong`, () => {
      const group = (density?: 'form') =>
        renderToStaticMarkup(
          <Field {...(density && { density })} label="Termin" htmlFor="appointment" error="Bitte prüfen">
            {control}
          </Field>,
        ).match(/<div[^>]* role="group"[^>]*>/)?.[0];
      expect(group('form')).toMatch(/ bg-muted .* border-destructive/);
      expect(group('form')).not.toContain('opacity-50');
      expect(group()).toContain('opacity-50');
    });
  }
  for (const [name, control] of [
    ['duration', <DurationHoursInput key="duration" value="1" onChange={() => undefined} />],
    ['time', <TimeInput key="time" value="08:00" onChange={() => undefined} />],
    ['date', <DatePicker key="date" value={undefined} onChange={() => undefined} />],
  ] as const) {
    test(`${name} receives the owning Field name, description and invalid state`, () => {
      const html = renderToStaticMarkup(
        <Field
          htmlFor="appointment"
          label="Terminbeginn"
          description="Berliner Ortszeit"
          error="Bitte prüfen"
          required
        >
          {control}
        </Field>,
      );
      expect(html).toContain('id="appointment"');
      expect(html).toContain(
        name === 'duration'
          ? 'aria-describedby="appointment-error appointment-description"'
          : 'aria-describedby="appointment-error appointment-description appointment-required"',
      );
      if (name === 'duration') {
        expect(html).toContain('aria-invalid="true"');
        expect(html).toContain('aria-required="true"');
      } else {
        // ARIA group does not support aria-invalid; its error is announced
        // through describedby and data-invalid supplies the visual state.
        expect(html).toContain('data-invalid="true"');
        expect(html).toContain('aria-labelledby="appointment-label"');
      }
    });
  }
});
