import type { ReactElement, ReactNode } from 'react';

import { RecordHeading, StandardRecordHeader } from './page-header';
import { AREA_COLUMN, PageBody, PageShell } from './page-shell';

/**
 * The page of a record that is still a form: its path, its title and state as on a record, then one form
 * column. The form itself is a `FormLayout` without a header among the children.
 */
export function RecordFormFrame({
  back,
  number,
  title,
  badges,
  details,
  tools,
  children,
}: {
  back: { label: string; href: string };
  number: string;
  title: string;
  badges: ReactElement;
  details: readonly string[];
  /** The outlined steps on the record itself, right under its title. */
  tools?: ReactNode;
  children: ReactNode;
}) {
  return (
    <PageShell pattern="form">
      <PageBody className="p-0 sm:p-0">
        <div className="record-body px-4 sm:px-6 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
          <StandardRecordHeader breadcrumbs={[back, { label: number }]} actions={null} />
          <div style={AREA_COLUMN} className="grid min-w-0 grid-cols-1 gap-7.5 pt-3 md:pt-0">
            <div>
              <RecordHeading standard>
                <span className="block text-lg wrap-anywhere sm:text-2xl">{title}</span>
              </RecordHeading>
              <div className="record-meta mt-2 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-action wrap-anywhere text-muted-foreground">
                {badges}
                {details.map((detail) => (
                  <span key={detail}>{detail}</span>
                ))}
              </div>
            </div>
            {tools && <div className="flex flex-wrap items-center gap-2">{tools}</div>}
            <div data-pattern-region="fields" className="grid min-w-0 grid-cols-1 gap-7.5">
              {children}
            </div>
          </div>
        </div>
      </PageBody>
    </PageShell>
  );
}
