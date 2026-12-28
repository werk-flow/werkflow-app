import { FoundationRecord } from './foundation-record';
import { Check, SquarePen } from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { ComparisonFacts } from '@/components/shared/comparison-facts';
import { FormLayout } from '@/components/shared/form-layout';
import { RecordPage } from '@/components/shared/record-page';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RecordRow } from '@/components/shared/record-rows';
import { MetadataSection } from '@/components/shared/metadata-section';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

export type ComparisonExample =
  | 'request'
  | 'read'
  | 'form'
  | 'loading'
  | 'empty'
  | 'failed'
  | 'retry'
  | 'minimal';
declare global {
  interface Window {
    comparisonExample: ComparisonExample;
    ordinaryRecord?: boolean;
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
function ValuesForm({ onCancel }: { onCancel?: () => void }) {
  const [error, setError] = useState<string>();
  return (
    <FormLayout
      {...(onCancel && { cancel: onCancel })}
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
                    <Input name={label} defaultValue={onCancel ? value : ''} />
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
function Lines({ loading }: { loading: boolean }) {
  return (
    <div className="divide-y">
      {Array.from({ length: 28 }, (_, index) => (
        <RecordRow
          key={index}
          kind="quantity"
          status={null}
          loading={loading}
          title={products[index % products.length] ?? ''}
          quantity={`${index + 1} Stück`}
        />
      ))}
    </div>
  );
}

function Original({ loading, short }: { loading: boolean; short: boolean }) {
  return (
    <>
      <RecordRow
        kind="file"
        loading={loading}
        icon="original"
        title="RE-42.pdf"
        meta="Öffnen"
        link={{ href: '#original' }}
      />
      {!short && (
        <div className="hidden rounded-lg border p-6 md:block">
          {loading ? (
            <Skeleton className="h-6 w-1/2" />
          ) : (
            <p className="text-lg font-semibold">Musterhandel Nord</p>
          )}
          <div className="my-4">
            <MetadataSection
              isEditable={false}
              variant="compact"
              loading={loading}
              fields={values.slice(1, 5).map(([label, value]) => ({ label: compactLabel(label), value }))}
            />
          </div>
          <Lines loading={loading} />
        </div>
      )}
    </>
  );
}

function ComparisonPage({ example }: { example: ComparisonExample }) {
  const [failed, setFailed] = useState(example === 'retry' || example === 'failed');
  const loading = example === 'loading';
  const minimal = example === 'minimal';
  const [form, setForm] = useState(example === 'form' || minimal);
  const page = {
    variant: 'standard',
    number: 'RE-42',
    back: { label: 'Rechnungen', href: '/rechnungen' },
  } as const;
  if (example === 'empty')
    return (
      <RecordPage
        {...page}
        state={{
          kind: 'empty',
          empty: {
            title: 'Noch keine Rechnung',
            reason: 'Es wurde noch keine Datei hochgeladen.',
            done: true,
          },
        }}
      />
    );
  const failure = {
    kind: 'failed',
    message: 'Rechnung konnte nicht geladen werden.',
    retry: () => setFailed(false),
  } as const;
  if (example === 'failed' && failed) return <RecordPage {...page} state={failure} />;
  const section = (id: string, title: string, content: ReactElement, skeleton: ReactElement = content) => ({
    id,
    title,
    state: loading ? ({ kind: 'loading', skeleton } as const) : ({ kind: 'ready', content } as const),
  });
  const facts = [
    section(
      'values',
      'Rechnungsdaten',
      form ? (
        <ValuesForm {...(!minimal && { onCancel: () => setForm(false) })} />
      ) : (
        <MetadataSection
          isEditable={false}
          variant="compact"
          loading={loading}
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
  ];
  const original = [section('original', 'Original', <Original loading={loading} short={minimal} />)];
  const action = { label: 'Freigeben', id: 'approve', icon: Check, href: '#history' };
  const groups = {
    facts,

    main: [
      ...(minimal
        ? []
        : [
            failed
              ? { id: 'check', title: 'Prüfung', state: failure }
              : section(
                  'check',
                  'Prüfung',
                  <p>Die Beträge stimmen überein.</p>,
                  <Skeleton className="h-5 w-3/4" />,
                ),
          ]),
      ...(window.ordinaryRecord ? original : []),
    ],
    ...(!minimal && {
      side: { afterMain: [section('lines', 'Positionen', <Lines loading={loading} />)] },
      history: [
        section(
          'history',
          'Verlauf',
          <RecordRow kind="history" loading={loading} date="10.12.2026">
            Rechnung erhalten
          </RecordRow>,
        ),
      ],
    }),
  };
  const read = window.ordinaryRecord
    ? {}
    : { compareFacts: { mode: 'read' as const, original, pane: ComparisonFacts } };
  if (loading)
    return (
      <RecordPageFrame
        {...page}
        state={{
          kind: 'loading',
          ...read,
          next: { action, secondary: [{ label: 'Werte korrigieren', icon: SquarePen }] },
          ...groups,
        }}
      />
    );
  return (
    <RecordPage
      {...page}
      state={{
        kind: 'ready',
        title: 'Musterhandel Nord für Sanitärbedarf',
        ...(form
          ? {
              ...(window.ordinaryRecord
                ? {}
                : { compareFacts: { mode: 'form' as const, original, pane: ComparisonFacts } }),
              ...(!minimal && { next: { title: 'Werte eintragen' } }),
            }
          : {
              ...read,
              next: {
                title: '238,00 € prüfen',
                action,
                secondary: [
                  { id: 'edit', label: 'Werte korrigieren', icon: SquarePen, onClick: () => setForm(true) },
                ],
              },
            }),
        ...groups,
      }}
    />
  );
}

export function ComparisonRecord() {
  if (window.comparisonExample === 'request') return <FoundationRecord />;
  return (
    <div className="flex h-dvh flex-col">
      <main className="min-h-0 flex-1 [--shell-actions:0px]">
        <ComparisonPage example={window.comparisonExample} />
      </main>
      <div data-testid="dock" className="h-16 border-t bg-panel" />
    </div>
  );
}
