import type { ReactElement, ReactNode } from 'react';

import { ListFigures } from '@/components/shared/list-figures';
import { StaleRegion } from '@/components/shared/stale-region';
import { EmptyState } from '@/components/ui/empty-state';
import { SectionError } from '@/components/ui/section-error';
import {
  hasNoNumbers,
  WEEKLY_NUMBER_SECTIONS,
  weekLabel,
  type WeeklyNumbers,
} from '@/lib/weekly-numbers/format';
import type { OfficeStartRead } from './office-start-sections';
import { WeeklyFiguresFrame } from './weekly-figures-frame';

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

function figureStrip(week: WeeklyNumbers) {
  // A share's counts belong underneath its label. Reserve that line even for a missing denominator.
  return (
    <div className="whitespace-pre-line tabular-nums">
      <ListFigures
        items={figures.map(({ label, cell, share }) => {
          const number = cell(week);
          return {
            label: share ? `${label}\n${number.detail ?? '\u00a0'}` : label,
            value: number.value,
          };
        })}
      />
    </div>
  );
}

function weeklyContent(read: OfficeStartRead<WeeklyNumbers[]>, icon: ReactNode) {
  if (read.isLoading) return undefined;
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
      {icon}
      <EmptyState
        title="Noch keine Wochenzahlen"
        reason="Es gibt noch keine Zahlen zu Anfragen, Aufträgen, Übergaben oder Zeiten."
        nextStep="Sobald dein Team in WerkFlow arbeitet, erscheinen die Zahlen hier."
      />
    </>
  );
}

/**
 * Only for Admin. The server renders the empty state's `icon`: it is the sidebar's too, and a second import in the
 * browser's code makes the bundler cut the app shell into one more script (docs/technical/performance.md).
 */
export function WeeklyFigures({
  read,
  icon,
}: {
  read: OfficeStartRead<WeeklyNumbers[]>;
  icon: ReactNode;
}): ReactElement {
  const week = read.data?.at(-1);
  const label = week && weekLabel(week);
  const content = weeklyContent(read, icon);
  return (
    <WeeklyFiguresFrame period={label && `${label.title}, ${label.range} bis jetzt`}>
      {read.data ? (
        <StaleRegion stale={read.isStale} onRetry={read.replace}>
          {content}
        </StaleRegion>
      ) : (
        content
      )}
    </WeeklyFiguresFrame>
  );
}
