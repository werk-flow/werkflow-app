'use client';

import type { RegionState } from '@/components/shared/section';
import type { ReactElement, ReactNode } from 'react';
import { officeWorkLoading, workPlaceholder } from '../lifecycle/work-lifecycle-loading';
import { WorkBillingPartiesSkeleton } from '../shared/work-billing-parties-skeleton';
import { Link2, Plus, Upload, UserPlus } from 'lucide-react';
import { RecordPageFrame, type StandardRecord } from '@/components/shared/record-page-frame';
import { JOB_DISPATCH_CARD_SKELETON } from './job-dispatch-card';
import { RecordRow } from '@/components/shared/record-rows';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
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
const history = Array.from({ length: 4 }, (_, index) => (
  <RecordRow key={index} kind="history" loading date="">
    {null}
  </RecordRow>
));
const jobLabels = ['Auftragsnr.', 'Titel', 'Beschreibung', 'Priorität'];
const scheduleLabels = ['Datum', 'Uhrzeit', 'Dauer', 'Aufwand', 'Ort', 'Erstellt am'];
const facts = [...jobLabels, ...scheduleLabels].map((label) => ({ label, value: '' }));

function jobPlaceholder(id: string, title: string, skeleton: ReactElement) {
  return { id, title, state: { kind: 'loading', skeleton } satisfies RegionState };
}

function jobFactPlaceholder(id: string, title: string, children: ReactNode) {
  const region = (
    <div className="space-y-1">
      {workPlaceholder(title, 'w-fit text-action font-medium')}
      {children}
    </div>
  );
  return { id, region };
}

export function jobLoadingFacts(nested: boolean, project = false) {
  const fields = project
    ? [
        'Projektnummer',
        'Titel',
        'Beschreibung',
        'Status',
        'Geplanter Beginn',
        'Geplantes Ende',
        'Erstellt am',
      ].map((label) => ({ label, value: '' }))
    : facts;
  return [
    jobFactPlaceholder(
      'client',
      'Kunde',
      <>
        {workPlaceholder('Familie Beispiel', 'w-fit text-base font-semibold')}
        {workPlaceholder('Privat', 'w-fit text-action')}
        {workPlaceholder('0000 123456', 'w-fit text-action')}
        {workPlaceholder('Alex Beispiel (Hausverwaltung)', 'w-fit text-action')}
        {workPlaceholder('0000 234567', 'w-fit text-action')}
      </>,
    ),
    jobFactPlaceholder(
      'site',
      'Einsatzort',
      <>
        {workPlaceholder('Werkhalle Nord', 'w-fit text-action')}
        {workPlaceholder('Beispielweg 5, 10115 Berlin', 'w-fit text-action')}
        {workPlaceholder('Zugang über den Hof', 'w-fit text-action')}
      </>,
    ),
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
  shortTitle: true,
  badges: 'pair',
  customer: true,
  address: true,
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
        skeleton: <RecordRow kind="dated" loading date="" title="" meta=" " status={null} />,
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
  history: [jobPlaceholder('history', 'Verlauf', <>{history}</>)],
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
