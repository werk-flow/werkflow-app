import type { ReactElement } from 'react';
import { RoleLoading } from '@/components/organization/organization-context';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RecordRow } from '@/components/shared/record-rows';
import type { RegionState } from '@/components/shared/section';
import { MetadataFacts } from '@/components/shared/metadata-value-row';
import { Skeleton } from '@/components/ui/skeleton';
import { FIELD_JOBS_BACK } from '@/lib/ui/nav-names';
import { EMPLOYEE_FILES_NOTE } from './project-detail-status';

const pending = (skeleton: ReactElement) => ({ kind: 'loading', skeleton }) satisfies RegionState;
const DETAILS = [
  { label: 'Projektnummer', shortLabel: 'Projektnr.', value: '' },
  ...['Titel', 'Beschreibung'].map((label) => ({ label, value: '' })),
  { label: 'Status', value: '', skeleton: <Skeleton className="h-5.5 w-16" /> },
  ...['Geplanter Beginn', 'Geplantes Ende', 'Erstellt am'].map((label) => ({ label, value: '' })),
];
const status = <span className="h-5.5 w-20" />;
const jobs = (
  <div className="divide-y">
    {[0, 1].map((key) => (
      <RecordRow key={key} kind="dated" visit loading date="" time=" " title="" status={status} />
    ))}
  </div>
);
const files = (
  <div className="divide-y">
    {[0, 1, 2].map((key) => (
      <RecordRow key={key} kind="file" loading title="" meta=" " icon="document" actions />
    ))}
  </div>
);

/** The page of an assigned employee while its reads run. */
function EmployeeProjectLoading() {
  return (
    <RecordPageFrame
      variant="standard"
      back={FIELD_JOBS_BACK}
      number="Projekt"
      state={{
        kind: 'loading',
        badges: true,
        customer: true,
        main: [
          { id: 'lifecycle', region: <Skeleton className="h-48 rounded-lg" /> },
          { id: 'progress', title: 'Fortschritt', state: pending(<Skeleton className="h-2" />) },
          { id: 'jobs', title: 'Deine Aufträge in diesem Projekt', count: null, state: pending(jobs) },
        ],
        facts: [
          { id: 'details', title: 'Details', state: pending(<MetadataFacts fields={DETAILS} loading />) },
          { id: 'client', title: 'Kunde', state: pending(<Skeleton className="h-16" />) },
        ],
        side: {
          afterFacts: [
            {
              id: 'files',
              title: 'Dokumente',
              count: null,
              note: EMPLOYEE_FILES_NOTE,
              state: pending(files),
            },
          ],
        },
        continuation: ['Arbeitsnachweise', 'Gesamte Zeiterfassung'].map((title) => ({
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
