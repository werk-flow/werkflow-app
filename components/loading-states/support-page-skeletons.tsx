import { FormLayout } from '@/components/shared/form-layout';
import { FILING_PAGE } from '@/components/support/report-labels';
import { FilingFieldsSkeleton } from '@/components/support/report-placeholders';

/** Mirrors the filing page. */
export function SupportFilingPageSkeleton() {
  return (
    <FormLayout
      header={FILING_PAGE.header}
      cancel={false}
      state={{
        kind: 'loading',
        sections: [
          {
            fields: (
              <>
                <p className="text-sm text-muted-foreground">{FILING_PAGE.intro}</p>
                <FilingFieldsSkeleton />
              </>
            ),
          },
        ],
        submit: { label: FILING_PAGE.submit },
      }}
    />
  );
}
