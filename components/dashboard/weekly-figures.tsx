import { ChartColumn, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactElement } from 'react';

import { ListFigures } from '@/components/shared/list-figures';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { KindIcon } from '@/components/ui/kind-icon';
import { SectionError } from '@/components/ui/section-error';
import { WEEKLY_NUMBER_SECTIONS, weekLabel, type WeeklyNumbers } from '@/lib/weekly-numbers/format';
import type { readWeeklyOutcomeNumbers } from '@/lib/weekly-numbers/reads';

type Report = Awaited<ReturnType<typeof readWeeklyOutcomeNumbers>>;
type WeeklyFiguresProps =
  | { result: Extract<Report, { success: true }> | null; onRetry?: never }
  | { result: Extract<Report, { success: false }>; onRetry: () => Promise<unknown> | void };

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

function weeklyContent(props: WeeklyFiguresProps, current: WeeklyNumbers | undefined) {
  if (!props.result) {
    return (
      <div role="status" aria-label="Wochenzahlen laden">
        {figureStrip()}
      </div>
    );
  }
  if (props.onRetry !== undefined) {
    return (
      <SectionError title="Die Wochenzahlen konnten nicht geladen werden" onRetry={props.onRetry}>
        Kalender und Aufgaben kannst du weiter nutzen.
      </SectionError>
    );
  }
  if (current && props.result.weeks.some(hasActivity)) return figureStrip(current);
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

function hasActivity(week: WeeklyNumbers): boolean {
  return (
    week.handover.released > 0 ||
    week.workReports.finished > 0 ||
    week.timeCapture.entries > 0 ||
    Object.values(week.overdue).some((count) => count > 0)
  );
}

/** Render only after the server resolves admin membership. Null holds the place of the running week. */
export function WeeklyFigures(props: WeeklyFiguresProps): ReactElement {
  const week = props.result?.success ? props.result.weeks.at(-1) : undefined;
  const label = week && weekLabel(week);
  return (
    <section aria-label="Wochenzahlen">
      <div className="text-action text-muted-foreground">
        Die ganze Firma · nie für einzelne Personen ·{' '}
        <span className="whitespace-nowrap">
          {label ? `${label.title}, ${label.range} bis jetzt` : 'Die laufende Woche bis jetzt'}
        </span>{' '}
        <Button variant="link" size="sm" asChild>
          <Link href="/kennzahlen" prefetch={false}>
            Wochenzahlen
            <ChevronRight aria-hidden="true" />
          </Link>
        </Button>
      </div>
      {weeklyContent(props, week)}
    </section>
  );
}
