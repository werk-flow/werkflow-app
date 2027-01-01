import { FormPair } from '@/components/shared/form-body';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Field } from '@/components/ui/field';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
import { ATTACHMENTS_FIELD } from '@/lib/problem-reports/messages';

import { FILING_PAGE, REPORT_PAGE } from './report-labels';

// The shapes support's pages hold while they load: a report's running text, its triage fields and the filing form's.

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

function FieldSkeleton({ label, hint, control }: { label: string; hint?: string; control: string }) {
  return (
    <Field
      density="form"
      label={<UnseenWords>{label}</UnseenWords>}
      description={hint && <UnseenWords>{hint}</UnseenWords>}
    >
      <Skeleton className={`w-full ${control}`} />
    </Field>
  );
}

const TRIAGE = REPORT_PAGE.triage;
const SINGLE_LINE = 'h-11 md:h-9';
const TEXT = 'min-h-22 md:min-h-18.5';

/** The four triage fields, each as high as its control. */
export function TriageFieldsSkeleton() {
  return (
    <>
      <FormPair>
        <FieldSkeleton label={TRIAGE.status} control={SINGLE_LINE} />
        <FieldSkeleton label={TRIAGE.bucket} control={SINGLE_LINE} />
      </FormPair>
      <FieldSkeleton label={TRIAGE.assignee} control={SINGLE_LINE} />
      <FieldSkeleton label={TRIAGE.response} hint={TRIAGE.responseHint} control={TEXT} />
    </>
  );
}

/** The filing form's fields before an organization is chosen, as support opens it from the queue. */
export function FilingFieldsSkeleton() {
  return (
    <>
      <FormPair>
        <FieldSkeleton label={FILING_PAGE.organization} control={SINGLE_LINE} />
        <FieldSkeleton label={FILING_PAGE.member} hint={FILING_PAGE.memberHint} control={SINGLE_LINE} />
      </FormPair>
      <FieldSkeleton label={FILING_PAGE.description} hint={FILING_PAGE.descriptionHint} control={TEXT} />
      <Field
        density="form"
        label={<UnseenWords>{ATTACHMENTS_FIELD.label}</UnseenWords>}
        description={<UnseenWords>{ATTACHMENTS_FIELD.description}</UnseenWords>}
      >
        <ButtonSkeleton variant="outline">{ATTACHMENTS_FIELD.button}</ButtonSkeleton>
      </Field>
    </>
  );
}
