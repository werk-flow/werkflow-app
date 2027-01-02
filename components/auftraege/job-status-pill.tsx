import { StatusPill } from '@/components/ui/badge';
import type { Job } from '@/lib/jobs/types';

import { jobStatusPill } from './job-status';

/** A job's state as its pill: the work state, or the legacy status without one. */
export function JobStatusPill({ job }: { job: Pick<Job, 'status' | 'executionState'> }) {
  return <StatusPill {...jobStatusPill(job)} />;
}
