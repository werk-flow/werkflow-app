import type { ReactElement } from 'react';
import { RoleLoading } from '@/components/organization/organization-context';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import type { RegionState } from '@/components/shared/section';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList } from '@/components/ui/skeleton-table';
import { JOB_BACK } from '../job-detail/job-record-labels';

const pending = (skeleton: ReactElement) => ({ kind: 'loading', skeleton }) satisfies RegionState;
const DETAILS = [
  { label: 'Projektnummer', shortLabel: 'Projektnr.', value: '' },
  ...['Titel', 'Beschreibung'].map((label) => ({ label, value: '' })),
  { label: 'Status', value: '', skeleton: <Skeleton className="h-5.5 w-16" /> },
  ...['Geplanter Beginn', 'Geplantes Ende', 'Erstellt am'].map((label) => ({ label, value: '' })),
];
const jobs = (
  <SkeletonList count={4} interactive>
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2">
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-4 w-40" />
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-5 w-14" />
        <Skeleton className="h-3 w-20" />
      </div>
    </div>
  </SkeletonList>
);

/** The page of an assigned employee while its reads run. */
function EmployeeProjectLoading() {
  return (
    <RecordPageFrame
      variant="standard"
      back={JOB_BACK}
      number="Projekt"
      state={{
        kind: 'loading',
        badges: true,
        main: [
          { id: 'lifecycle', region: <Skeleton className="h-48 rounded-lg" /> },
          { id: 'progress', title: 'Fortschritt', state: pending(<Skeleton className="h-2" />) },
          { id: 'jobs', title: 'Deine Aufträge in diesem Projekt', count: null, state: pending(jobs) },
        ],
        facts: [
          { id: 'details', title: 'Details', state: pending(<MetadataFacts fields={DETAILS} loading />) },
          { id: 'client', title: 'Kunde', state: pending(<Skeleton className="h-16" />) },
        ],
        continuation: ['Arbeitsnachweise', 'Dokumente', 'Gesamte Zeiterfassung'].map((title) => ({
          id: title,
          title,
          state: pending(<Skeleton className="h-16" />),
        })),
      }}
    />
  );
}

/** Every role opens a project at the same address, so each one waits on its own frame. */
export function ProjectLoading({ office }: { office: ReactElement }) {
  return <RoleLoading office={office} field={<EmployeeProjectLoading />} />;
}
