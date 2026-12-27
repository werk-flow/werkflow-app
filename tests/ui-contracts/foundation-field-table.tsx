import { FieldRow, FieldTable } from '@/components/shared/field-table';
import { Input } from '@/components/ui/input';
import { AMOUNT_KIND } from '@/lib/ui/amount-input';
import { Group } from './foundation-parts';

const COLUMNS = [
  { label: 'Stundensatz (€)', short: true, kind: AMOUNT_KIND },
  { label: 'Zuschlag (%)', short: true },
  { label: 'Text auf der Rechnung', short: false },
  { label: 'Kostenstelle', short: true },
];

const WORK = [
  { name: 'Montage', values: ['62,00', '25', 'Montage und Inbetriebnahme', '4100'], errors: [] },
  {
    name: 'Notdienst an Sonn- und Feiertagen',
    values: ['', '100', 'Notdiensteinsatz mit Anfahrt', '42'],
    errors: ['Gib den Stundensatz an.', '', '', 'Gib eine Kostenstelle mit genau vier Ziffern an.'],
  },
  { name: 'Wartung', values: ['58,00', '0', 'Wartung der Heizung', '4300'], errors: [] },
];

export function FieldTableExample() {
  return (
    <Group
      title="FieldTable"
      note="Eine Zeile Felder je Eintrag. Am Handy eine Karte, in der zwei kurze Felder nebeneinander stehen."
    >
      <FieldTable
        heads={[{ label: 'Tätigkeit' }, ...COLUMNS.map(({ label }) => ({ label }))]}
        renderRows={(layout) =>
          WORK.map(({ name, values, errors }) => (
            <FieldRow
              key={name}
              layout={layout}
              name={name}
              cells={COLUMNS.map(({ label, short, kind }, index) => ({
                key: label,
                short,
                field: { label, error: errors[index] },
                content: (
                  <Input kind={kind} defaultValue={values[index]} aria-label={`${label} für ${name}`} />
                ),
              }))}
            />
          ))
        }
      />
    </Group>
  );
}
