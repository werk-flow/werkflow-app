import { BarChart3, History, Plus } from 'lucide-react';

import { WorkListSkeleton } from '@/components/auftraege/list/work-list-skeleton';
import { ContextualDocumentsSkeleton } from '@/components/dokumente/contextual-documents-layout';
import {
  ASSIGNED_JOBS,
  ATTENDANCE,
  EMPLOYEE_BACK,
  EMPLOYEE_HISTORY,
} from '@/components/mitarbeiter/mitarbeiter-detail-labels';
import { MemberDayLoading } from '@/components/mitarbeiter/mitarbeiter-detail-time-layout';
import { EmbeddedWeekChartSkeleton } from '@/components/shared/week-chart';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RecordRow } from '@/components/shared/record-rows';
import {
  PERSONNEL_LOADING,
  EmployeeQualificationsLoading,
  ResponsibilitiesLoading,
} from '@/components/mitarbeiter/mitarbeiter-detail-personnel-loading';

function loadingEmployeeFacts(labels: string[]) {
  return <MetadataFacts loading fields={labels.map((label) => ({ label, value: '' }))} />;
}

const FACTS = [
  {
    id: 'profile',
    title: 'Profil',
    state: {
      kind: 'loading',
      skeleton: loadingEmployeeFacts(['Vorname', 'Nachname', 'E-Mail', 'Rolle', 'Beigetreten']),
    },
  },
  {
    id: 'personal',
    title: 'Personalien',
    state: {
      kind: 'loading',
      skeleton: loadingEmployeeFacts([
        'Personalnr.',
        'Telefon',
        'Private E-Mail',
        'Straße',
        'PLZ',
        'Ort',
        'Notfallkontakt',
        'Notfallkontakt Telefon',
        'Eintritt',
        'Austritt',
        'Notizen',
      ]),
    },
  },
] as const;
const SIDE = {
  afterMain: [
    { id: 'qualifications', region: <EmployeeQualificationsLoading /> },
    { id: 'responsibilities', region: <ResponsibilitiesLoading /> },
  ],
  afterFacts: [
    {
      id: 'files',
      state: {
        kind: 'loading',
        skeleton: (
          <ContextualDocumentsSkeleton
            title="Dokumente & Bilder"
            bare
            canUpload
            canAttach
            emphasizeUpload={false}
          />
        ),
      },
    },
  ],
} as const;
export default function MitarbeiterDetailLoading() {
  return (
    <RecordPageFrame
      variant="standard"
      back={EMPLOYEE_BACK}
      fallback="Mitarbeiter"
      state={{
        kind: 'loading',
        badges: true,
        customer: true,
        menu: true,
        next: { detail: true },
        facts: FACTS,
        main: [
          { id: 'day', region: <MemberDayLoading /> },
          {
            id: 'week',
            title: ATTENDANCE,
            icon: BarChart3,
            state: { kind: 'loading', skeleton: <EmbeddedWeekChartSkeleton /> },
          },
          {
            id: 'jobs',
            title: ASSIGNED_JOBS,
            count: '\u2007',
            action: { label: 'Erstellen', icon: Plus, loading: true },
            state: { kind: 'loading', skeleton: <WorkListSkeleton rows={3} /> },
          },
          ...PERSONNEL_LOADING,
        ],
        side: SIDE,
        history: [
          {
            id: 'history',
            title: EMPLOYEE_HISTORY,
            icon: History,
            state: {
              kind: 'loading',
              skeleton: (
                <RecordRow kind="history" loading date="">
                  {null}
                </RecordRow>
              ),
            },
          },
        ],
      }}
    />
  );
}
