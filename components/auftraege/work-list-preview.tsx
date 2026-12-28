import { PREVIEW_FAILED } from './work-list-copy';
import { FactLine } from '@/components/shared/fact-line';
import { useClientRead } from '@/hooks/use-client-read';
import { readInBackground } from '@/lib/data/background-read-client';
import { SectionError } from '@/components/ui/section-error';
import { JobPreviewFactsSkeleton } from './list/job-list-frame';
import { MapPin, UserRound } from 'lucide-react';
import { ListPreview } from '@/components/shared/list-rows';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import { getJobDisplayTitle, getProjectDisplayTitle } from '@/lib/jobs/types';
import type { UnifiedListEntry } from '@/lib/jobs/unified-list';
import { workState } from './list/unified-auftraege-display';

function OfficeFacts({
  organizationId,
  targetType,
  targetId,
}: {
  organizationId: string;
  targetType: 'job' | 'project';
  targetId: string;
}) {
  const { data, failure } = useClientRead({
    deps: [organizationId, targetType, targetId],
    read: (signal) => readInBackground('work-list-preview', { organizationId, targetType, targetId }, signal),
    failureMessage: PREVIEW_FAILED,
  });
  if (failure) return <SectionError failure={failure} />;
  if (!data) return <JobPreviewFactsSkeleton />;
  return (
    <>
      {data.address && <FactLine icon={MapPin}>{data.address}</FactLine>}
      {data.lead && <FactLine icon={UserRound}>Bauleitung {data.lead}</FactLine>}
    </>
  );
}

/** The assignee only sees fields already available on this row. */
export default function WorkListPreview({
  entry,
  clientMap,
  organizationId,
  onClose,
}: {
  entry: UnifiedListEntry;
  organizationId: string | undefined;
  clientMap: Record<string, string>;
  onClose: () => void;
}) {
  const record = entry.type === 'project' ? entry.project : entry.job;
  const job = 'jobNumber' in record;
  const { pill, source } = workState(record);
  const number = job ? record.jobNumber : record.projectNumber;
  const customer = record.clientId && clientMap[record.clientId];
  return (
    <ListPreview
      number={number ?? ''}
      title={job ? getJobDisplayTitle(record) : getProjectDisplayTitle(record)}
      href={job ? jobDetailHref(record) : projectDetailHref(record)}
      onClose={onClose}
      meta={
        <>
          {pill}
          {source && <span>{source}</span>}
          {customer && <span className="wrap-anywhere">{customer}</span>}
        </>
      }
    >
      {organizationId ? (
        <OfficeFacts
          organizationId={organizationId}
          targetType={job ? 'job' : 'project'}
          targetId={record.id}
        />
      ) : (
        job && record.location && <FactLine icon={MapPin}>{record.location}</FactLine>
      )}
    </ListPreview>
  );
}
