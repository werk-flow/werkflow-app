import { StatusPill } from '@/components/ui/badge';
import { PROBLEM_REPORT_STATUS_LABELS } from '@/lib/problem-reports/messages';
import type { ProblemReportStatus } from '@/lib/problem-reports/types';

/** A report's status, in the one style its reporter and support both read. */
export function ReportStatusBadge({ status }: { status: ProblemReportStatus }) {
  return (
    <StatusPill domain="problemReport" state={status}>
      {PROBLEM_REPORT_STATUS_LABELS[status]}
    </StatusPill>
  );
}
