import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactElement, ReactNode } from 'react';

import { FiguresCaption } from '@/components/shared/figures-caption';
import { ListFigures } from '@/components/shared/list-figures';
import { Button } from '@/components/ui/button';

// The report's words, held equal to it by a test: every role's loading view carries this file, never the report.
const FIGURES = [
  { label: 'Überfällig am Ende der Woche', value: '' },
  { label: 'Übergaben freigegeben', value: '' },
  { label: 'Abgeschlossene Aufträge mit Arbeitsbericht\n\u00a0', value: '' },
  { label: 'Zeiten selbst gestempelt\n\u00a0', value: '' },
];

const PLACEHOLDER = (
  <div role="status" aria-label="Wochenzahlen laden">
    <div className="whitespace-pre-line tabular-nums">
      <ListFigures loading items={FIGURES} />
    </div>
  </div>
);

/** The caption and the way to the report over the running week's figures, or over their place while they load. */
export function WeeklyFiguresFrame({
  period = 'Die laufende Woche bis jetzt',
  children = PLACEHOLDER,
}: {
  period?: string | undefined;
  children?: ReactNode;
}): ReactElement {
  return (
    <section aria-label="Wochenzahlen">
      <FiguresCaption about="Die ganze Firma · nie für einzelne Personen" period={period}>
        <Button variant="link" size="sm" asChild>
          <Link href="/kennzahlen" prefetch={false}>
            Wochenzahlen
            <ChevronRight aria-hidden="true" />
          </Link>
        </Button>
      </FiguresCaption>
      {children}
    </section>
  );
}
