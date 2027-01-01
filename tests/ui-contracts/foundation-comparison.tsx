import { Check, SquarePen } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { ComparisonFacts } from '@/components/shared/comparison-facts';
import { FormLayout } from '@/components/shared/form-layout';
import { RecordPage } from '@/components/shared/record-page';
import { RecordRow } from '@/components/shared/record-rows';
import { MetadataSection } from '@/components/shared/metadata-section';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

export type ComparisonExample = 'read' | 'form';
declare global {
  interface Window {
    comparisonExample: ComparisonExample;
  }
}

const values = [
  ['Lieferant', 'Musterhandel Nord'],
  ['Rechnungsnummer', 'RE-42'],
  ['Rechnungsdatum', '10.12.2026'],
  ['Fällig am', '09.01.2027'],
  ['Brutto', '238,00 €'],
  ['Netto', '200,00 €'],
  ['USt.', '38,00 €'],
  ['Bestellung', 'B-230'],
  ['Lieferschein', 'L-336'],
  ['Kundennummer', 'K-41'],
  ['Ansprechpartner', 'Max Beispiel'],
  ['Straße', 'Musterweg 1'],
  ['PLZ', '10115'],
  ['Ort', 'Berlin'],
] as const;
function ValuesForm({ onCancel }: { onCancel: () => void }) {
  const [error, setError] = useState<string>();
  return (
    <FormLayout
      cancel={onCancel}
      state={{
        kind: 'ready',
        sections: [
          {
            fields: (
              <>
                {values.map(([label, value], index) => (
                  <Field
                    key={label}
                    label={label}
                    density="form"
                    htmlFor={`value-${index}`}
                    error={index === 0 ? error : undefined}
                  >
                    <Input name={label} defaultValue={value} />
                  </Field>
                ))}
              </>
            ),
          },
        ],
        submit: { label: 'Werte speichern', pending: false },
        onSubmit: (event) => {
          const message = new FormData(event.currentTarget).get('Lieferant')
            ? undefined
            : 'Gib einen Lieferanten ein.';
          setError(message);
          focusFirstInvalidField({ 'value-0': message });
        },
      }}
    />
  );
}

function compactLabel(label: string) {
  switch (label) {
    case 'Rechnungsnummer':
      return 'Nummer';
    case 'Rechnungsdatum':
      return 'Datum';
    case 'Kundennummer':
      return 'Kundennr.';
    case 'Ansprechpartner':
      return 'Kontakt';
    default:
      return label;
  }
}

const products = ['Kupferrohr', 'Heizkörper', 'Ventil', 'Rohrschelle'];
function Lines() {
  return (
    <div className="divide-y">
      {Array.from({ length: 28 }, (_, index) => (
        <RecordRow
          key={index}
          kind="quantity"
          status={null}
          title={products[index % products.length] ?? ''}
          quantity={`${index + 1} Stück`}
        />
      ))}
    </div>
  );
}

function Original() {
  return (
    <>
      <RecordRow kind="file" icon="original" title="RE-42.pdf" meta="Öffnen" link={{ href: '#original' }} />
      <div className="hidden rounded-lg border p-6 md:block">
        <p className="text-lg font-semibold">Musterhandel Nord</p>
        <div className="my-4">
          <MetadataSection
            isEditable={false}
            variant="compact"
            fields={values.slice(1, 5).map(([label, value]) => ({ label: compactLabel(label), value }))}
          />
        </div>
        <Lines />
      </div>
    </>
  );
}

const section = (id: string, title: string, content: ReactElement) => ({
  id,
  title,
  state: { kind: 'ready', content } as const,
});

function ComparisonPage({ example }: { example: ComparisonExample }) {
  const [form, setForm] = useState(example === 'form');
  const comparison = {
    original: [section('original', 'Original', <Original />)],
    pane: ComparisonFacts,
  };
  return (
    <RecordPage
      variant="standard"
      number="RE-42"
      back={{ label: 'Rechnungen', href: '/rechnungen' }}
      state={{
        kind: 'ready',
        title: 'Musterhandel Nord für Sanitärbedarf',
        ...(form
          ? {
              compareFacts: { mode: 'form' as const, ...comparison },
              next: { title: 'Werte eintragen' },
            }
          : {
              compareFacts: { mode: 'read' as const, ...comparison },
              next: {
                title: '238,00 € prüfen',
                action: { label: 'Freigeben', id: 'approve', icon: Check, href: '#history' },
                secondary: [
                  { id: 'edit', label: 'Werte korrigieren', icon: SquarePen, onClick: () => setForm(true) },
                ],
              },
            }),
        facts: [
          section(
            'values',
            'Rechnungsdaten',
            form ? (
              <ValuesForm onCancel={() => setForm(false)} />
            ) : (
              <MetadataSection
                isEditable={false}
                variant="compact"
                fields={values.map(([label, value]) => ({
                  label: compactLabel(label),
                  value:
                    label === 'Lieferant' ? (
                      <a className="text-primary-text" href="#values">
                        {value}
                      </a>
                    ) : (
                      value
                    ),
                }))}
              />
            ),
          ),
        ],
        main: [section('check', 'Prüfung', <p>Die Beträge stimmen überein.</p>)],
        side: { afterMain: [section('lines', 'Positionen', <Lines />)] },
        history: [
          section(
            'history',
            'Verlauf',
            <RecordRow kind="history" date="10.12.2026">
              Rechnung erhalten
            </RecordRow>,
          ),
        ],
      }}
    />
  );
}

export function ComparisonRecord() {
  return (
    <div className="flex h-dvh flex-col">
      <main className="min-h-0 flex-1 [--shell-actions:0px]">
        <ComparisonPage example={window.comparisonExample} />
      </main>
      <div data-testid="dock" className="h-16 border-t bg-panel" />
    </div>
  );
}
