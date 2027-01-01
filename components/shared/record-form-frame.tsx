import type { ComponentProps, ReactElement, ReactNode } from 'react';

import { RecordHeading, StandardRecordHeader } from './page-header';
import { AREA_COLUMN, PageBody, PageShell } from './page-shell';
import { StaleRegion } from './stale-region';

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
  actions = null,
  tools,
  stale,
  children,
}: {
  back: { label: string; href: string };
  /** Left out while the record has none: its title names it. */
  number?: string;
  title: string;
  badges: ReactElement;
  details: readonly string[];
  /** The rare steps at the right end of the header, such as `RecordToolsMenu`. */
  actions?: ReactNode;
  /** The outlined steps on the record itself, right under its title. */
  tools?: ReactNode;
  /** For a page that keeps its last read: after a failed refresh all but the way back turns inert. */
  stale?: Pick<ComponentProps<typeof StaleRegion>, 'stale' | 'onRetry'> | undefined;
  children: ReactNode;
}) {
  const content = (
    <>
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
      {tools && <div className="mt-7.5 flex flex-wrap items-center gap-2">{tools}</div>}
      <div data-pattern-region="fields" className="mt-7.5 grid min-w-0 grid-cols-1 gap-7.5">
        {children}
      </div>
    </>
  );
  return (
    <PageShell pattern="form">
      <PageBody className="p-0 sm:p-0">
        <div className="record-body px-4 sm:px-6 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
          <StandardRecordHeader
            breadcrumbs={[back, ...(number ? [{ label: number }] : [])]}
            actions={actions}
          />
          {/* No grid: it would keep clear of the floating actions over its full height. */}
          <div style={AREA_COLUMN} className="min-w-0 pt-3 md:pt-0">
            {stale ? <StaleRegion {...stale}>{content}</StaleRegion> : content}
          </div>
        </div>
      </PageBody>
    </PageShell>
  );
}
