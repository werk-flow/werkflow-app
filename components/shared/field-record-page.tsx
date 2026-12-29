import type { ReactNode } from 'react';
import { FieldRecordFrame, type FieldSections } from './field-record-frame';
import { RecordHeading } from './page-header';
import { RecordTitle } from './record-title';

export function FieldRecordPage({
  title,
  status,
  goal,
  ...sections
}: FieldSections & {
  title: string;
  status: ReactNode;
  goal: ReactNode;
}) {
  return (
    <FieldRecordFrame
      {...sections}
      summary={
        <div className="record-summary mb-3 flow-root pt-3 max-md:[&>h1]:leading-tight md:pt-0">
          <div className="mb-2.5 flex flex-wrap items-center gap-2 text-action font-medium md:mb-2">
            {status}
          </div>
          <RecordHeading standard>
            <RecordTitle title={title} />
          </RecordHeading>
          {goal && <div className="mt-1 text-action whitespace-pre-wrap text-muted-foreground">{goal}</div>}
        </div>
      }
    />
  );
}
