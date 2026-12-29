'use client';

import {
  PROJECT_FACTS_GRID,
  PROJECT_READINESS,
} from '@/components/auftraege/project-detail/project-detail-status';
import { Check } from 'lucide-react';
import { jobLoadingFacts, workRecordLoading } from '@/components/auftraege/job-detail/job-record-loading';
import { JOB_BACK } from '@/components/auftraege/job-detail/job-record-labels';
import { workPlaceholder } from '@/components/auftraege/lifecycle/work-lifecycle-loading';
import { RoleLoading } from '@/components/organization/organization-context';
import { RecordNextStep } from '@/components/shared/record-groups';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RecordRow } from '@/components/shared/record-rows';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';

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
// Reserve the wrapped title and status while the job column is narrow.
const officeRows = (
  <div className="@container divide-y">
    {[
      ['64%', '40%'],
      ['48%', '52%'],
      ['72%', '34%'],
    ].map(([title, detail]) => (
      <ListRow
        key={title}
        variant="record"
        skeleton
        className="flex min-h-20.5 items-center gap-3 @sm:min-h-19 @lg:min-h-13"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Skeleton className="h-3.5" style={{ width: title }} />
          <Skeleton className="h-3" style={{ width: detail }} />
        </div>
        <Skeleton className="h-5.5 w-21 shrink-0 rounded-sm" />
      </ListRow>
    ))}
  </div>
);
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
    <RoleLoading
      office={officeRows}
      field={
        <div className="divide-y">
          {Array.from({ length: 3 }, (_, i) => (
            <RecordRow key={i} kind="dated" loading date="" time=" " title="" meta=" " status={status} />
          ))}
        </div>
      }
    />
  </div>
);
export default function ProjectDetailLoading() {
  const facts = jobLoadingFacts(true, true);
  return (
    <RecordPageFrame
      variant="standard"
      back={JOB_BACK}
      number="Projekt"
      state={{
        ...workRecordLoading,
        shortTitle: true,
        badges: true,
        side: {
          ...workRecordLoading.side,
          afterFacts: workRecordLoading.side.afterFacts.map((item) => ({ ...item, title: 'Dokumente' })),
        },
        main: [
          { id: 'overview', region: next },
          { id: 'progress', region: progress },
          { id: 'jobs', region: jobs },
        ],
        facts: facts.filter((fact) => fact.id !== 'project'),
        continuation: workRecordLoading.continuation.filter(
          (item) => item.id !== 'dispatch' && item.id !== 'team',
        ),
      }}
    />
  );
}
