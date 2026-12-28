'use client';

import { officeWorkLoading, workPlaceholder } from '../lifecycle/work-lifecycle-loading';
import { WorkBillingPartiesSkeleton } from '../shared/work-billing-parties-skeleton';
import { Link2, Plus, Upload, UserPlus } from 'lucide-react';
import { RecordPageFrame, type StandardRecord } from '@/components/shared/record-page-frame';
import { JOB_DISPATCH_CARD_SKELETON } from './job-dispatch-card';
import { RecordRow } from '@/components/shared/record-rows';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { JOB_BACK, JOB_BOARD, JOB_CALL, JOB_EDIT, JOB_INVOICE, JOB_ROUTE } from './job-record-labels';

const materialActions = (
  <div className="flex flex-wrap gap-2">
    {['Entnahme buchen', 'Verbraucht', 'Zurücklegen', 'Reservieren'].map((label) => (
      <ButtonSkeleton key={label} size="sm" variant="outline" buttonClassName="px-2.5">
        <span className="size-4" />
        {label}
      </ButtonSkeleton>
    ))}
    <IconButtonSkeleton />
    <IconButtonSkeleton />
  </div>
);
const stock = Array.from({ length: 4 }, (_, index) => (
  <div key={index} className="border-b py-3 last:border-b-0">
    <RecordRow kind="quantity" loading title="" quantity="" status={null} />
    {materialActions}
  </div>
));
const files = Array.from({ length: 3 }, (_, index) => (
  <RecordRow key={index} kind="file" loading title="" meta=" " icon="document" actions />
));
const history = Array.from({ length: 4 }, (_, index) => (
  <RecordRow key={index} kind="history" loading date="">
    {null}
  </RecordRow>
));
const facts = [
  'Auftragsnr.',
  'Titel',
  'Beschreibung',
  'Priorität',
  'Datum',
  'Uhrzeit',
  'Dauer',
  'Aufwand',
  'Ort',
  'Erstellt am',
].map((label) => ({ label, value: '' }));

const loading: StandardRecord['state'] = {
  kind: 'loading',
  action: JOB_EDIT,
  menu: true,
  shortTitle: true,
  badges: 'pair',
  customer: true,
  address: true,
  quick: [JOB_CALL, JOB_ROUTE],
  companion: JOB_INVOICE,
  main: [
    { id: 'overview', region: officeWorkLoading },
    {
      id: 'visits',
      title: 'Einsätze',
      count: null,
      action: { ...JOB_BOARD, loading: true },
      state: {
        kind: 'loading',
        skeleton: <RecordRow kind="dated" loading date="" title="" meta=" " status={null} />,
      },
    },
  ],
  facts: [
    {
      id: 'client',
      region: (
        <div className="space-y-1">
          {workPlaceholder('Kunde', 'w-fit text-action font-medium')}
          {workPlaceholder('Familie Beispiel', 'w-fit text-base font-semibold')}
          {workPlaceholder('Privat', 'w-fit text-action')}
          {workPlaceholder('0000 123456', 'w-fit text-action')}
          {workPlaceholder('Alex Beispiel (Hausverwaltung)', 'w-fit text-action')}
          {workPlaceholder('0000 234567', 'w-fit text-action')}
        </div>
      ),
    },
    {
      id: 'site',
      region: (
        <div className="space-y-1">
          {workPlaceholder('Einsatzort', 'w-fit text-action font-medium')}
          {workPlaceholder('Werkhalle Nord', 'w-fit text-action')}
          {workPlaceholder('Beispielweg 5, 10115 Berlin', 'w-fit text-action')}
          {workPlaceholder('Zugang über den Hof', 'w-fit text-action')}
        </div>
      ),
    },
    {
      id: 'project',
      region: (
        <div className="space-y-1">
          {workPlaceholder('Projekt', 'w-fit text-action font-medium')}
          <ButtonSkeleton variant="outline">Keinem Projekt zugeordnet</ButtonSkeleton>
        </div>
      ),
    },
    {
      id: 'details',
      title: 'Details',
      state: { kind: 'loading', skeleton: <MetadataFacts fields={facts} loading /> },
    },
    {
      id: 'lead',
      title: 'Projektleitung',
      state: {
        kind: 'loading',
        skeleton: (
          <div className="space-y-3">
            <Skeleton className="h-16" />
            <ButtonSkeleton variant="outline" size="sm">
              Projektleitung benennen
            </ButtonSkeleton>
          </div>
        ),
      },
    },
    { id: 'parties', region: <WorkBillingPartiesSkeleton bare /> },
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
        id: 'files',
        title: 'Dokumente & Bilder',
        actions: [
          { label: 'Verknüpfen', icon: Link2, loading: true, outline: true },
          { label: 'Hochladen', icon: Upload, loading: true, outline: true },
        ],
        count: null,
        state: { kind: 'loading', skeleton: <>{files}</> },
      },
    ],
  },
  continuation: [
    {
      id: 'dispatch',
      title: 'Mein Einsatz',
      state: { kind: 'loading', skeleton: JOB_DISPATCH_CARD_SKELETON },
    },
    {
      id: 'team',
      title: 'Zugewiesene Mitarbeiter',
      count: null,
      action: { label: 'Zuweisen', icon: UserPlus, loading: true },
      state: {
        kind: 'loading',
        skeleton: <RecordRow kind="file" loading title="" meta=" " icon="document" actions />,
      },
    },
    {
      id: 'qualification',
      title: 'Qualifikationsabdeckung',
      state: {
        kind: 'loading',
        skeleton: (
          <div className="space-y-4">
            <Skeleton className="h-5 w-3/4" />
            <div className="flex flex-wrap items-end gap-2">
              <Skeleton className="h-11 min-w-56 flex-1 md:h-9" />
              <ButtonSkeleton variant="outline">Hinzufügen</ButtonSkeleton>
            </div>
            <Skeleton className="h-16" />
          </div>
        ),
      },
    },
    {
      id: 'steps',
      title: 'Arbeitsschritte',
      count: null,
      action: { label: 'Hinzufügen', icon: Plus, loading: true },
      state: { kind: 'loading', skeleton: <Skeleton className="h-24" /> },
    },
    {
      id: 'evidence',
      title: 'Arbeitsnachweise',
      action: { label: 'Neu', icon: Plus, loading: true },
      state: { kind: 'loading', skeleton: <Skeleton className="h-16" /> },
    },
    {
      id: 'time',
      title: 'Zeiterfassung & Aktivität',
      state: {
        kind: 'loading',
        skeleton: (
          <div className="space-y-2">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-8 w-3/4" />
            <Skeleton className="h-8 w-1/2" />
          </div>
        ),
      },
    },
    {
      id: 'template',
      title: 'Arbeitsvorlage',
      state: {
        kind: 'loading',
        skeleton: <ButtonSkeleton variant="outline">Vorlage anwenden</ButtonSkeleton>,
      },
    },
  ],
  history: [{ id: 'history', title: 'Verlauf', state: { kind: 'loading', skeleton: <>{history}</> } }],
};

export function JobRecordLoading() {
  return <RecordPageFrame variant="standard" back={JOB_BACK} number="Auftrag" state={loading} />;
}
