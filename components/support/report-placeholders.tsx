import { FormPair } from '@/components/shared/form-body';
import { Field } from '@/components/ui/field';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';

import { REPORT_PAGE } from './report-labels';

// The shapes a report's page holds while it loads: its running text and its triage fields.

/** Two lines of running text. */
export function ReportTextSkeleton() {
  return <Skeleton className="h-10 w-full" />;
}

/** Words that still load: a bar as long as they are, wraps included. */
function UnseenWords({ children }: { children: string }) {
  return (
    <span {...skeletonProps()}>
      <span className="invisible">{children}</span>
    </span>
  );
}

function TriageFieldSkeleton({ label, control }: { label: string; control: string }) {
  return (
    <Field density="form" label={<UnseenWords>{label}</UnseenWords>}>
      <Skeleton className={`w-full ${control}`} />
    </Field>
  );
}

const TRIAGE = REPORT_PAGE.triage;
const SINGLE_LINE = 'h-11 md:h-9';

/** The four triage fields, each as high as its control. */
export function TriageFieldsSkeleton() {
  return (
    <>
      <FormPair>
        <TriageFieldSkeleton label={TRIAGE.status} control={SINGLE_LINE} />
        <TriageFieldSkeleton label={TRIAGE.bucket} control={SINGLE_LINE} />
      </FormPair>
      <TriageFieldSkeleton label={TRIAGE.assignee} control={SINGLE_LINE} />
      <Field
        density="form"
        label={<UnseenWords>{TRIAGE.response}</UnseenWords>}
        description={<UnseenWords>{TRIAGE.responseHint}</UnseenWords>}
      >
        <Skeleton className="min-h-22 w-full md:min-h-18.5" />
      </Field>
    </>
  );
}
