import { ChartColumn, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactElement } from 'react';

import { FiguresCaption, ListFigures } from '@/components/shared/list-figures';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { KindIcon } from '@/components/ui/kind-icon';
import { SectionError } from '@/components/ui/section-error';
import {
  hasNoNumbers,
  WEEKLY_NUMBER_SECTIONS,
  weekLabel,
  type WeeklyNumbers,
} from '@/lib/weekly-numbers/format';
import type { OfficeStartRead } from './office-start-sections';

const figures = ['ueberfaellig-gesamt', 'freigegeben', 'arbeitsberichte', 'selbst-erfasst'].map((id) => {
  for (const section of WEEKLY_NUMBER_SECTIONS) {
    const row = section.rows.find((candidate) => candidate.id === id);
    if (row)
      return {
        label: row.total ? section.title : row.label,
        cell: row.cell,
        share: section.id === 'nutzung',
      };
  }
  throw new Error(`Missing weekly report row: ${id}`);
});

function figureStrip(week?: WeeklyNumbers) {
  // A share's counts belong underneath its label. Reserve that line even for a missing denominator.
  return (
    <div className="whitespace-pre-line tabular-nums">
      <ListFigures
        loading={!week}
        items={figures.map(({ label, cell, share }) => {
          const number = week && cell(week);
          return {
            label: share ? `${label}\n${number?.detail ?? '\u00a0'}` : label,
            value: number?.value ?? '',
          };
        })}
      />
    </div>
  );
}

function weeklyContent(read?: OfficeStartRead<WeeklyNumbers[]>) {
  if (!read || read.isLoading) {
    return (
      <div role="status" aria-label="Wochenzahlen laden">
        {figureStrip()}
      </div>
    );
  }
  if (!read.data) {
    return (
      <SectionError title="Die Wochenzahlen konnten nicht geladen werden" onRetry={read.replace}>
        Kalender und Aufgaben kannst du weiter nutzen.
      </SectionError>
    );
  }
  const current = read.data.at(-1);
  if (current && !hasNoNumbers(read.data)) return figureStrip(current);
  return (
    <>
      <KindIcon action={ChartColumn} />
      <EmptyState
        title="Noch keine Wochenzahlen"
        reason="Es gibt noch keine Zahlen zu Anfragen, Aufträgen, Übergaben oder Zeiten."
        nextStep="Sobald dein Team in WerkFlow arbeitet, erscheinen die Zahlen hier."
      />
    </>
  );
}

/** Only for Admin. Without a `read` it holds the place of the running week. */
export function WeeklyFigures({ read }: { read?: OfficeStartRead<WeeklyNumbers[]> }): ReactElement {
  const week = read?.data?.at(-1);
  const label = week && weekLabel(week);
  const content = weeklyContent(read);
  return (
    <section aria-label="Wochenzahlen">
      <FiguresCaption
        about="Die ganze Firma · nie für einzelne Personen"
        period={label ? `${label.title}, ${label.range} bis jetzt` : 'Die laufende Woche bis jetzt'}
      >
        <Button variant="link" size="sm" asChild>
          <Link href="/kennzahlen" prefetch={false}>
            Wochenzahlen
            <ChevronRight aria-hidden="true" />
          </Link>
        </Button>
      </FiguresCaption>
      {read?.data ? (
        <StaleRegion stale={read.isStale} onRetry={read.replace}>
          {content}
        </StaleRegion>
      ) : (
        content
      )}
    </section>
  );
}
