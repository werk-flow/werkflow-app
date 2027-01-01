'use client';

import { Check } from 'lucide-react';

import { RecordNextStep } from '@/components/shared/record-groups';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RecordRow } from '@/components/shared/record-rows';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import {
  filesPlaceholder,
  jobLoadingFacts,
  jobPlaceholder,
  materialPlaceholder,
  workRecordLoading,
  workSectionsLoading,
} from '../job-detail/job-record-loading';
import { JOB_BACK, PROJECT_DOCUMENTS } from '../job-detail/job-record-labels';
import { PROJECT_READINESS } from '../lifecycle/work-lifecycle-empty';
import { workPlaceholder } from '../lifecycle/work-lifecycle-loading';
import { PROJECT_FACTS_GRID } from './project-detail-status';

const next = (
  <div className="space-y-3">
    <RecordNextStep
      step={{
        kind: 'loading',
        title: 'Nächster Schritt: Arbeiten am Projekt prüfen und abschließen',
        action: { icon: Check, label: 'Ausführung abschließen' },
      }}
    />
    <div className="flex flex-wrap gap-2">
      {['In Ausführung', 'Geplant', 'Startbereit'].map((state) => (
        <Skeleton key={state}>
          <span className="glyph invisible flex gap-1 px-2 py-0.75 text-xs font-semibold whitespace-nowrap">
            {state}
          </span>
        </Skeleton>
      ))}
      <Skeleton>
        <span className="invisible block border px-2 py-0.5 text-xs font-medium whitespace-nowrap">
          Automatisch abgeleitet
        </span>
      </Skeleton>
    </div>
  </div>
);
const progress = (
  <div>
    <div className="flex items-center justify-between">
      {workPlaceholder('Fortschritt', 'w-fit text-base font-semibold')}
      <Skeleton className="h-8 w-12" />
    </div>
    <Skeleton className="mt-3 h-2" />
    {workPlaceholder('1 von 5 Aufträgen abgeschlossen   2 in Bearbeitung', 'mt-3 w-fit text-sm')}
    {workPlaceholder(PROJECT_READINESS, 'mt-2 w-fit text-action')}
    <div className={PROJECT_FACTS_GRID}>
      {[
        '15.01.2027 – 22.02.2027',
        'Keine Projektleitung',
        'Geplante Qualifikationen',
        'Werkhalle Nord',
        '4 Materialpositionen',
        'Im Zeitplan',
      ].map((label) => (
        <div key={label} className="flex gap-1.5">
          <Skeleton className="size-4 shrink-0" />
          {workPlaceholder(label, 'w-fit text-action')}
        </div>
      ))}
    </div>
  </div>
);
const status = <span className="h-5.5 w-20" />;
const jobs = (
  <div>
    <div className="mb-2.5 flex flex-wrap items-center gap-x-2.5">
      {workPlaceholder('Aufträge in diesem Projekt 3', 'mr-auto w-fit text-base font-semibold')}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <ButtonSkeleton variant="ghost" size="sm">
          <span className="size-4" />
          Auftrag hinzufügen
        </ButtonSkeleton>
        <ButtonSkeleton variant="ghost" size="sm">
          Zuweisen
        </ButtonSkeleton>
      </div>
    </div>
    <div className="divide-y">
      {Array.from({ length: 3 }, (_, i) => (
        <RecordRow key={i} kind="dated" visit loading date="" time=" " title="" meta=" " status={status} />
      ))}
    </div>
  </div>
);
const { steps, template, qualification, evidence, time } = workSectionsLoading;
const continuation = [
  { ...jobPlaceholder('steps', 'Arbeitsschritte', steps), count: null },
  template,
  jobPlaceholder('qualification', 'Geplante Qualifikationen', qualification),
  evidence,
  jobPlaceholder('time', 'Gesamte Zeiterfassung', time),
];

/** The office's project page while its reads run. It travels in the page's own download. */
export function ProjectRecordLoading() {
  const facts = jobLoadingFacts(true, true);
  return (
    <RecordPageFrame
      variant="standard"
      back={JOB_BACK}
      number="Projekt"
      state={{
        ...workRecordLoading,
        // WerkFlow KI's button belongs to a job.
        utility: false,
        badges: true,
        side: {
          afterMain: [materialPlaceholder('12 zusammengefasste Artikel aus Projekt und Aufträgen')],
          afterFacts: [filesPlaceholder(PROJECT_DOCUMENTS)],
        },
        main: [
          { id: 'overview', region: next },
          { id: 'progress', region: progress },
          { id: 'jobs', region: jobs },
        ],
        facts: facts.filter((fact) => fact.id !== 'project'),
        continuation,
      }}
    />
  );
}
