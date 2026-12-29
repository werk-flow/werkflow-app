import type { ReactNode } from 'react';
import { JobDetailContentIntent } from '@/components/auftraege/job-detail/job-detail-content-intent';

// The job list and the job page meet in this segment, so the list can start the office job page's
// download without holding that page's code itself.
export default function JobsLayout({ children }: { children: ReactNode }) {
  return <JobDetailContentIntent>{children}</JobDetailContentIntent>;
}
