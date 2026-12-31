'use client';

import { useKiReleased } from '@/components/loading-states/ki-release';
import { AI_SUBJECT_TASKS } from '@/lib/ai/subject';
import type { RegionState } from '@/components/shared/section';
import type { ReactElement, ReactNode } from 'react';
import { officeWorkLoading, workPlaceholder } from '../lifecycle/work-lifecycle-loading';
import { WorkBillingPartiesSkeleton } from '../shared/work-billing-parties-skeleton';
import { Link2, Plus, Upload, UserPlus } from 'lucide-react';
import { RecordPageFrame, type StandardRecord } from '@/components/shared/record-page-frame';
import { JOB_DISPATCH_CARD_SKELETON } from './job-dispatch-card';
import { RecordRow } from '@/components/shared/record-rows';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { cn } from '@/lib/utils';
import * as labels from './job-record-labels';

const stock = Array.from({ length: 4 }, (_, index) => (
  <div key={index} className="border-b pb-2 last:border-b-0">
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1">
        <RecordRow kind="quantity" loading title="" quantity="" status="Nicht entnommen" />
      </div>
      <div className="flex shrink-0">
        <IconButtonSkeleton />
        <IconButtonSkeleton />
      </div>
    </div>
    {workPlaceholder('Material · Lager Hauptlager', 'w-fit text-xs')}
  </div>
));

function fileRow(key: number) {
  return <RecordRow key={key} kind="file" loading title="" meta=" " icon="document" actions />;
}
const files = Array.from({ length: 3 }, (_, index) => fileRow(index));
const history = (
  <div className="divide-y">
    {['70%', '54%', '62%', '48%'].map((width) => (
      <ListRow
        key={width}
        variant="record"
        skeleton
        className="grid gap-4"
        style={{ gridTemplateColumns: '110px minmax(0, 1fr)' }}
      >
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-3" style={{ width }} />
      </ListRow>
    ))}
  </div>
);

// Let ordinary text wrap in the space left by the edit button, even in the narrow desktop column.
function wrappedValue(words: string) {
  return (
    <span className="min-w-0 flex-1">
      <span {...skeletonProps()} style={{ boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' }}>
        <span className="invisible">{words}</span>
      </span>
    </span>
  );
}

function editableFact(label: string, value = <Skeleton className="h-3 w-1/2 self-center" />) {
  const skeleton = (
    <>
      {value}
      <span className="-my-px ml-auto flex size-5 shrink-0 items-center justify-center">
        <span {...skeletonProps('size-3.5')} />
      </span>
    </>
  );
  return { label, value: '', skeleton };
}

const facts = [
  { label: 'Auftragsnr.', value: '' },
  editableFact('Titel', wrappedValue('Heizkörper im Obergeschoss austauschen')),
  editableFact(
    'Beschreibung',
    wrappedValue('Die alten Heizkörper austauschen und den Betriebsdruck der Anlage kontrollieren.'),
  ),
  editableFact('Priorität', <Skeleton className="h-5.5 w-16" />),
  ...['Datum', 'Uhrzeit', 'Dauer', 'Aufwand', 'Ort'].map((label) => editableFact(label)),
  { label: 'Erstellt am', value: '' },
];

export function jobPlaceholder(id: string, title: string, skeleton: ReactElement) {
  return { id, title, state: { kind: 'loading', skeleton } satisfies RegionState };
}

function jobFactPlaceholder(id: string, title: string, children: ReactNode, project = false) {
  const region = (
    <div className="space-y-1">
      {workPlaceholder(title, cn('w-fit font-medium', project ? 'text-xs' : 'text-action'))}
      {children}
    </div>
  );
  return { id, region };
}

function JobKiPlaceholder() {
  const released = useKiReleased();
  if (!released) return null;
  return (
    <ButtonSkeleton variant="outline" className="mt-2">
      <span className="size-4" />
      {AI_SUBJECT_TASKS.auftrag.button}
    </ButtonSkeleton>
  );
}

const projectFacts = [
  { label: 'Projektnummer', shortLabel: 'Projektnr.', value: '' },
  editableFact('Titel', wrappedValue('Heizzentrale Nord')),
  editableFact('Beschreibung', wrappedValue('Die Heizzentrale mit ihrer Regelung erneuern.')),
  { label: 'Status', value: '', skeleton: <Skeleton className="h-5.5 w-16" /> },
  editableFact('Geplanter Beginn'),
  editableFact('Geplantes Ende'),
  { label: 'Erstellt am', value: '' },
];

function relationPlaceholders(project: boolean) {
  const client = jobFactPlaceholder(
    'client',
    'Kunde',
    <>
      {workPlaceholder('Familie Beispiel', cn('w-fit text-base font-semibold', project && 'leading-5'))}
      {workPlaceholder('Privat', 'w-fit text-action')}
      {workPlaceholder('0000 123456', 'w-fit text-action')}
      {workPlaceholder('Alex Beispiel (Hausverwaltung)', 'w-fit text-action')}
      {workPlaceholder('0000 234567', 'w-fit text-action')}
    </>,
    project,
  );
  const site = jobFactPlaceholder(
    'site',
    'Einsatzort',
    <>
      {workPlaceholder('Werkhalle Nord', 'w-fit text-action')}
      {workPlaceholder('Beispielweg 5, 10115 Berlin', 'w-fit text-action')}
      {workPlaceholder('Zugang über den Hof', 'w-fit text-action')}
    </>,
    project,
  );
  if (!project) return [client, site];
  // The project reads its site and contact together, so one stale region holds both facts.
  const region = (
    <div className="space-y-6">
      {client.region}
      {site.region}
    </div>
  );
  return [{ id: 'client', region }];
}

export function jobLoadingFacts(nested: boolean, project = false) {
  return [
    ...relationPlaceholders(project),
    jobFactPlaceholder(
      'project',
      'Projekt',
      nested ? (
        <>
          {workPlaceholder('Heizzentrale Nord', 'w-fit text-action font-semibold')}
          {workPlaceholder('PRO-2026-007', 'w-fit text-action')}
        </>
      ) : (
        <ButtonSkeleton variant="outline">{labels.NO_PROJECT}</ButtonSkeleton>
      ),
    ),
    jobPlaceholder(
      'details',
      project ? 'Projekt' : 'Details',
      <MetadataFacts fields={project ? projectFacts : facts} loading />,
    ),
    jobPlaceholder(
      'lead',
      'Projektleitung',
      nested && !project ? (
        workPlaceholder('Alex Beispiel', 'w-fit text-action')
      ) : (
        <div className="space-y-3">
          <Skeleton className="h-16" />
          <ButtonSkeleton variant="outline" size="sm">
            Projektleitung benennen
          </ButtonSkeleton>
        </div>
      ),
    ),
    { id: 'parties', region: <WorkBillingPartiesSkeleton bare /> },
  ];
}

const qualification = (
  <div className="space-y-4">
    <Skeleton className="h-5 w-3/4" />
    <div className="flex flex-wrap items-end gap-2">
      <Skeleton className="h-11 min-w-56 flex-1 md:h-9" />
      <ButtonSkeleton variant="outline">Hinzufügen</ButtonSkeleton>
    </div>
    <Skeleton className="h-16" />
  </div>
);
const steps = <Skeleton className="h-24" />;
const time = (
  <div className="space-y-2">
    <Skeleton className="h-12 w-full" />
    <Skeleton className="h-8 w-3/4" />
    <Skeleton className="h-8 w-1/2" />
  </div>
);
const evidence = {
  ...jobPlaceholder('evidence', 'Arbeitsnachweise', <Skeleton className="h-16" />),
  action: { label: 'Neu', icon: Plus, loading: true as const },
};
const template = jobPlaceholder(
  'template',
  'Arbeitsvorlage',
  <ButtonSkeleton variant="outline">Vorlage anwenden</ButtonSkeleton>,
);

/** Sections that the project's page places in its own order. */
export const workSectionsLoading = { steps, template, qualification, evidence, time };

export const workRecordLoading = {
  kind: 'loading',
  action: labels.JOB_EDIT,
  menu: true,
  badges: 'pair',
  customer: true,
  address: true,
  utility: <JobKiPlaceholder />,
  quick: [labels.JOB_CALL, labels.JOB_ROUTE],
  companion: labels.JOB_INVOICE,
  main: [
    { id: 'overview', region: officeWorkLoading },
    {
      id: 'visits',
      title: 'Einsätze',
      count: null,
      action: { ...labels.JOB_BOARD, loading: true },
      state: {
        kind: 'loading',
        skeleton: <RecordRow kind="dated" visit loading date="" time=" " title="" status={null} />,
      },
    },
  ],
  side: {
    afterMain: [
      {
        id: 'material',
        region: (
          <>
            <div className="mb-2.5 flex items-center gap-2">
              {workPlaceholder('Material 4', 'mr-auto text-base font-semibold')}
              <ButtonSkeleton variant="ghost" size="sm">
                <span className="size-4" />
                Material planen
              </ButtonSkeleton>
              <IconButtonSkeleton />
            </div>
            {stock}
          </>
        ),
      },
    ],
    afterFacts: [
      {
        ...jobPlaceholder('files', 'Dokumente & Bilder', <>{files}</>),
        actions: [
          { label: 'Verknüpfen', icon: Link2, loading: true, outline: true },
          { label: 'Hochladen', icon: Upload, loading: true, outline: true },
        ],
        count: null,
      },
    ],
  },
  continuation: [
    jobPlaceholder('dispatch', 'Mein Einsatz', JOB_DISPATCH_CARD_SKELETON),
    {
      ...jobPlaceholder('team', 'Zugewiesene Mitarbeiter', fileRow(0)),
      count: null,
      action: { label: 'Zuweisen', icon: UserPlus, loading: true },
    },
    jobPlaceholder('qualification', 'Qualifikationsabdeckung', qualification),
    {
      ...jobPlaceholder('steps', 'Arbeitsschritte', steps),
      count: null,
      action: { label: 'Hinzufügen', icon: Plus, loading: true },
    },
    evidence,
    jobPlaceholder('time', 'Zeiterfassung & Aktivität', time),
    template,
  ],
  history: [jobPlaceholder('history', 'Verlauf', history)],
} satisfies StandardRecord['state'];

export function JobRecordLoading({ nested = false }: { nested?: boolean }) {
  return (
    <RecordPageFrame
      variant="standard"
      back={labels.JOB_BACK}
      number="Auftrag"
      state={{ ...workRecordLoading, facts: jobLoadingFacts(nested) }}
    />
  );
}
