import { MapPin } from 'lucide-react';
import { ListPreview } from '@/components/shared/list-rows';
import { jobDetailHref, projectDetailHref } from '@/lib/jobs/routes';
import { getJobDisplayTitle, getProjectDisplayTitle } from '@/lib/jobs/types';
import type { UnifiedListEntry } from '@/lib/jobs/unified-list';
import { workState } from './list/unified-auftraege-display';

/** Show only fields already available to the assignee on this row. */
export function WorkListPreview({
  entry,
  clientMap,
  onClose,
}: {
  entry: UnifiedListEntry;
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
      {...(number && { number })}
      title={job ? getJobDisplayTitle(record) : getProjectDisplayTitle(record)}
      href={job ? jobDetailHref(record) : projectDetailHref(record)}
      onClose={onClose}
      meta={
        <>
          {pill}
          {source && <span>{source}</span>}
          {customer && <span className="min-w-0 wrap-anywhere">{customer}</span>}
        </>
      }
    >
      {job && record.location && (
        <div className="flex items-start gap-2 text-action">
          <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 wrap-anywhere">{record.location}</span>
        </div>
      )}
    </ListPreview>
  );
}
