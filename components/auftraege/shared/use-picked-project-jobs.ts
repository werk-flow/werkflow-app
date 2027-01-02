import { useState } from 'react';
import type { JobEntityOption } from '@/lib/jobs/option-types';
import { pickedProjectJobs, type PickedProjectJob } from '@/lib/jobs/project-job-links';

/**
 * The selected jobs, each with the customer it had when it was picked. The picker reads its options again
 * after every pick, so its current option may already hold a colleague's change.
 */
export function usePickedProjectJobs(ids: string[], options: JobEntityOption[]): PickedProjectJob[] {
  const [earlier, setEarlier] = useState<PickedProjectJob[]>([]);
  const picked = pickedProjectJobs(ids, options, earlier);
  // Adopted during render and compared by value: the options can be a new array on each render.
  if (JSON.stringify(picked) !== JSON.stringify(earlier)) setEarlier(picked);
  return picked;
}
