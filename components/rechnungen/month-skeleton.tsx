import { ListResultFrame, ListResultSkeleton } from '@/components/shared/list-result-frame';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { textPlaceholder } from '@/components/shared/text-placeholder';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RecordNextStep } from '@/components/shared/record-groups';
import { Pencil } from 'lucide-react';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';

export const MONTHS_BACK = { label: 'Buchhaltung', href: '/rechnungen/buchhaltung' };
export const CONTROL_LABELS = ['Belege', 'Buchungen', 'Soll', 'Haben', 'Summe brutto'];

// Measure wrapping with the same type and row parts as a populated month.
function separatedPlaceholder(text: string) {
  return textPlaceholder(text, 'ring-2 ring-inset ring-background');
}
function MonthFindingPlaceholders() {
  return (
    <div className="divide-y">
      <ListResultFrame
        title={
          <div className="text-sm font-semibold">
            {separatedPlaceholder('Konto für Anzahlungsrechnungen mit 7 % USt. fehlt')}
          </div>
        }
        meta={separatedPlaceholder('Betrifft eine Rechnung. Frag deine Steuerberatung nach dem Konto.')}
        below={
          <ButtonSkeleton variant="outline" size="sm">
            Konto eintragen
          </ButtonSkeleton>
        }
      />
      <ListResultFrame
        title={
          <div className="text-sm font-semibold">
            {separatedPlaceholder('Der vollständige Name des Kunden auf der Rechnung ist zu lang')}
          </div>
        }
        below={
          <ButtonSkeleton variant="outline" size="sm">
            Name kürzen
          </ButtonSkeleton>
        }
        meta={separatedPlaceholder('Der Name ist zu lang für DATEV. Die betroffenen Belege stehen hier.')}
      />
    </div>
  );
}

export function MonthPageSkeleton({ title }: { title?: string }) {
  const rows = (count: number) => (
    <>
      {Array.from({ length: count }, (_, i) => (
        <ListResultSkeleton key={i} meta="…" />
      ))}
    </>
  );
  return (
    <RecordPageFrame
      variant="standard"
      back={MONTHS_BACK}
      number={title ?? null}
      state={{
        kind: 'ready',
        title: title ?? MONTHS_BACK.label,
        badges: separatedPlaceholder('Status'),
        customer: separatedPlaceholder('Punkte zu klären'),
        next: {
          region: (
            <RecordNextStep
              step={{
                kind: 'loading',
                action: { icon: Pencil, label: 'Nummern vergeben' },
                title: '2 Kunden haben noch keine Debitorennummer',
                detail:
                  'Kunden ohne Debitorennummer. Betrifft mehrere Rechnungen aus diesem Monat. Danach sind noch 2 Punkte zu klären.',
              }}
            />
          ),
        },
        main: [
          {
            id: 'punkte',
            title: 'Außerdem zu klären',
            count: null,
            state: { kind: 'loading', skeleton: <MonthFindingPlaceholders /> },
          },
        ],
        facts: [
          {
            id: 'summen',
            title: 'Kontrollsummen',
            state: {
              kind: 'loading',
              skeleton: (
                <MetadataFacts loading fields={CONTROL_LABELS.map((label) => ({ label, value: '' }))} />
              ),
            },
          },
        ],
        continuation: [
          { id: 'belege', title: 'Belege', count: null, state: { kind: 'loading', skeleton: rows(5) } },
        ],
      }}
    />
  );
}
