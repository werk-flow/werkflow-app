import type { TimeActivitySelection } from '@werkflow/contracts/time-activity';

/** The activity of one tap: its kind, on a job or none, with every optional detail left open. */
export function createActivitySelection(
  kind: TimeActivitySelection['kind'],
  jobId: string | null = null,
): TimeActivitySelection {
  if (kind === 'break') {
    return { kind, allocationKind: 'none' };
  }
  if (kind === 'standby') {
    return { kind, allocationKind: 'none', standbyContext: 'unspecified' };
  }
  if (kind === 'travel') {
    return jobId
      ? { kind, allocationKind: 'job', jobId, travelRoute: 'unspecified', travelRole: 'unspecified' }
      : {
          kind,
          allocationKind: 'unallocated',
          jobId: null,
          travelRoute: 'unspecified',
          travelRole: 'unspecified',
        };
  }
  if (kind === 'internal_activity') {
    return { kind, allocationKind: 'internal_activity', internalType: 'internal_work' };
  }
  return jobId
    ? { kind, allocationKind: 'job', jobId }
    : { kind, allocationKind: 'unallocated', jobId: null };
}
