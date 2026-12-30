import type { BackgroundReadInput } from '@/lib/data/background-reads';
import { PREVIEW_FAILED } from './work-list-copy';
import { FactLine } from '@/components/shared/fact-line';
import { useLiveView } from '@/hooks/use-live-view';
import { isEventForRow } from '@/lib/realtime/events';
import { StaleRegion } from '@/components/shared/stale-region';
import { describeFailure } from '@werkflow/copy/action-messages';
import { readInBackground } from '@/lib/data/background-read-client';
import { SectionError } from '@/components/ui/section-error';
import { JobPreviewFacts, JobPreviewFactsSkeleton } from './list/job-list-frame';
import { MapPin, UserRound } from 'lucide-react';
import { ListPreview } from '@/components/shared/list-rows';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import { getJobDisplayTitle, getProjectDisplayTitle } from '@/lib/jobs/types';
import type { UnifiedListEntry } from '@/lib/jobs/unified-list';
import { workState } from './list/unified-auftraege-display';

function OfficeFacts(input: BackgroundReadInput<'work-list-preview'>) {
  const { targetType, targetId } = input;
  const view = useLiveView({
    tables: [
      'jobs',
      'projects',
      'client_sites',
      'work_leads',
      'employee_records',
      'profile_signals',
      'organization_members',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
    ],
    eventFilter: (event) => {
      if (event.table === 'jobs') return targetType === 'job' && isEventForRow(event, targetId);
      if (event.table === 'projects') return targetType === 'project' && isEventForRow(event, targetId);
      return true;
    },
    read: async ({ signal }) => {
      const result = await readInBackground('work-list-preview', input, signal);
      return result.success
        ? { ok: true, data: result }
        : {
            ok: false,
            error: describeFailure(result.error, { load_failed: PREVIEW_FAILED }, PREVIEW_FAILED),
          };
    },
  });
  const { data } = view;
  if (!data)
    return view.isLoading ? (
      <JobPreviewFactsSkeleton />
    ) : (
      <SectionError title={view.error ?? PREVIEW_FAILED} onRetry={view.replace} />
    );
  const facts = (
    <JobPreviewFacts>
      {data.address && <FactLine icon={MapPin}>{data.address}</FactLine>}
      {data.lead && <FactLine icon={UserRound}>Bauleitung {data.lead}</FactLine>}
    </JobPreviewFacts>
  );
  return view.isStale ? (
    <StaleRegion stale onRetry={view.replace}>
      {facts}
    </StaleRegion>
  ) : (
    facts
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
      facts={
        organizationId && (
          <OfficeFacts
            key={`${organizationId}:${entry.type}:${record.id}`}
            organizationId={organizationId}
            targetType={job ? 'job' : 'project'}
            targetId={record.id}
          />
        )
      }
    >
      {!organizationId && job && record.location && <FactLine icon={MapPin}>{record.location}</FactLine>}
    </ListPreview>
  );
}
