import { FieldRow, FieldTable, type FieldRowLayout } from '@/components/shared/field-table';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Group } from './foundation-parts';

const COLUMNS = [
  { label: 'Stundensatz (€)', short: true },
  { label: 'Zuschlag (%)', short: true },
  { label: 'Text auf der Rechnung' },
  { label: 'Kostenstelle', short: true },
];

const WORK = [
  { name: 'Montage', values: ['62,00', '25', 'Montage und Inbetriebnahme', '4100'], error: null },
  {
    name: 'Notdienst an Sonn- und Feiertagen',
    values: ['', '100', 'Notdiensteinsatz mit Anfahrt', '4200'],
    error: 'Gib den Stundensatz an.',
  },
];

function WorkRow({ work, layout }: { work: (typeof WORK)[number]; layout: FieldRowLayout }) {
  const { name, values, error } = work;
  return (
    <FieldRow
      layout={layout}
      name={name}
      cells={COLUMNS.map(({ label, short = false }, index) => {
        const invalid = error !== null && index === 0;
        const input = (
          <Input
            defaultValue={values[index]}
            aria-label={`${label} für ${name}`}
            aria-invalid={invalid || undefined}
          />
        );
        return {
          key: label,
          short,
          content:
            layout === 'row' ? (
              input
            ) : (
              <Field density="form" label={label} error={invalid && error}>
                {input}
              </Field>
            ),
        };
      })}
      // The card shows the error at its field.
      error={layout === 'row' ? error : null}
    />
  );
}

export function FieldTableExample() {
  return (
    <Group
      title="FieldTable"
      note="Eine Zeile Felder je Eintrag. Am Handy eine Karte, in der zwei kurze Felder nebeneinander stehen."
    >
      <FieldTable
        heads={[{ label: 'Tätigkeit' }, ...COLUMNS.map(({ label }) => ({ label }))]}
        renderRows={(layout) => WORK.map((work) => <WorkRow key={work.name} work={work} layout={layout} />)}
      />
    </Group>
  );
}
