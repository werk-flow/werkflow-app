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
import { jobMaterialsLoading } from '@/components/inventar/job-materials-loading';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import * as labels from './job-record-labels';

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
        <Skeleton className="h-3 w-18" />
        <Skeleton className="h-3" style={{ width }} />
      </ListRow>
    ))}
  </div>
);
const jobLabels = ['Auftragsnr.', 'Titel', 'Beschreibung', 'Priorität'];
const scheduleLabels = ['Datum', 'Uhrzeit', 'Dauer', 'Aufwand', 'Ort', 'Erstellt am'];
const facts = [...jobLabels, ...scheduleLabels].map((label) => ({ label, value: '' }));

function jobPlaceholder(id: string, title: string, skeleton: ReactElement) {
  return { id, title, state: { kind: 'loading', skeleton } satisfies RegionState };
}

function jobFactPlaceholder(id: string, title: string, children: ReactNode, project = false) {
  const labelClass = project ? 'w-fit text-xs font-medium' : 'w-fit text-action font-medium';
  const region = (
    <div className="space-y-1">
      {workPlaceholder(title, labelClass)}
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

function relationPlaceholders(project: boolean) {
  const client = jobFactPlaceholder(
    'client',
    'Kunde',
    <>
      {workPlaceholder(
        'Familie Beispiel',
        project ? 'w-fit text-base leading-5 font-semibold' : 'w-fit text-base font-semibold',
      )}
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

  // JobRelations keeps these two facts together even when the page stacks its sections.
  const region = (
    <div className="grid gap-5.5">
      {client.region}
      {site.region}
    </div>
  );
  return [{ id: 'client', region }];
}

export function jobLoadingFacts(nested: boolean, project = false) {
  const fields = project
    ? [
        { label: 'Projektnummer', shortLabel: 'Projektnr.', value: '' },
        ...['Titel', 'Beschreibung', 'Status', 'Geplanter Beginn', 'Geplantes Ende', 'Erstellt am'].map(
          (label) => ({ label, value: '' }),
        ),
      ]
    : facts;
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
    jobPlaceholder('details', project ? 'Projekt' : 'Details', <MetadataFacts fields={fields} loading />),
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

export const workRecordLoading = {
  kind: 'loading',
  action: labels.JOB_EDIT,
  menu: true,
  badges: 'pair',
  customer: true,
  address: true,
  quick: [labels.JOB_CALL, labels.JOB_ROUTE],
  companion: labels.JOB_INVOICE,
  side: {
    afterMain: [{ id: 'material', region: jobMaterialsLoading }],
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
    jobPlaceholder(
      'qualification',
      'Qualifikationsabdeckung',
      <div className="space-y-4">
        <Skeleton className="h-5 w-3/4" />
        <div className="flex flex-wrap items-end gap-2">
          <Skeleton className="h-11 min-w-56 flex-1 md:h-9" />
          <ButtonSkeleton variant="outline">Hinzufügen</ButtonSkeleton>
        </div>
        <Skeleton className="h-16" />
      </div>,
    ),
    {
      ...jobPlaceholder('steps', 'Arbeitsschritte', <Skeleton className="h-24" />),
      count: null,
      action: { label: 'Hinzufügen', icon: Plus, loading: true },
    },
    {
      ...jobPlaceholder('evidence', 'Arbeitsnachweise', <Skeleton className="h-16" />),
      action: { label: 'Neu', icon: Plus, loading: true },
    },
    jobPlaceholder(
      'time',
      'Zeiterfassung & Aktivität',
      <div className="space-y-2">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-8 w-1/2" />
      </div>,
    ),
    jobPlaceholder(
      'template',
      'Arbeitsvorlage',
      <ButtonSkeleton variant="outline">Vorlage anwenden</ButtonSkeleton>,
    ),
  ],
  history: [jobPlaceholder('history', 'Verlauf', history)],
} satisfies StandardRecord['state'];

export function JobRecordLoading({ nested = false }: { nested?: boolean }) {
  return (
    <RecordPageFrame
      variant="standard"
      back={labels.JOB_BACK}
      number="Auftrag"
      state={{
        ...workRecordLoading,
        utility: <JobKiPlaceholder />,
        main: [
          { id: 'overview', region: officeWorkLoading(nested) },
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
        facts: jobLoadingFacts(nested),
      }}
    />
  );
}
