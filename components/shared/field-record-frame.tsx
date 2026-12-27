import type { ReactNode, Ref } from 'react';
import { FieldFacts, FieldPosition } from './field-record-slots';
import type { FieldTab } from './field-record-page';
import { cn } from '@/lib/utils';
import { DetailColumns } from './detail-columns';
import { StandardRecordHeader, RecordHeading } from './page-header';
import { PageBody, PageShell } from './page-shell';
import { RecordTitle } from './record-title';

export type FieldRecordParts = {
  title: ReactNode;
  status: ReactNode;
  goal: ReactNode;
  tools?: ReactNode;
  place: ReactNode;
  quick: ReactNode;
  contact: ReactNode;
  steps: ReactNode;
  photos: ReactNode;
  material: ReactNode;
  proofs: ReactNode;
  time: ReactNode;
  details?: ReactNode;
  order?: ReactNode;
  execution?: ReactNode;
};

/** The phone and the wide work tracks share the same live sections, even across a resize. */
export function FieldRecordFrame({
  parts,
  tab,
  strip,
  headerRef,
  dockRef,
  noticeRef,
  placeholder,
}: {
  parts: FieldRecordParts;
  tab: FieldTab;
  strip: ReactNode;
  noticeRef?: Ref<HTMLDivElement>;
  headerRef?: Ref<HTMLDivElement>;
  dockRef?: Ref<HTMLDivElement>;
  placeholder?: ReactNode;
}) {
  return (
    <PageShell pattern="record-page">
      <PageBody className="p-0 sm:p-0">
        <div className="record-body mx-auto px-4 wrap-anywhere sm:px-6 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
          <StandardRecordHeader
            breadcrumbs={[{ label: 'Aufträge', href: '/auftraege' }, { label: 'Einsatz' }]}
            actions={
              <>
                {parts.tools}
                <FieldPosition desktop>
                  <div ref={headerRef} data-pattern-region="next" className="shrink-0 empty:hidden">
                    {placeholder}
                  </div>
                </FieldPosition>
              </>
            }
          />
          <div className="record-summary mb-4.5 flow-root pt-3 md:pt-0">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-action font-medium">
              {parts.status}
            </div>
            <RecordHeading standard>
              {typeof parts.title === 'string' ? <RecordTitle title={parts.title} /> : parts.title}
            </RecordHeading>
            {parts.goal && (
              <div className="mt-1 text-action whitespace-pre-wrap text-muted-foreground">{parts.goal}</div>
            )}
          </div>
          <div ref={noticeRef} className="mb-4 empty:hidden" />
          <DetailColumns layout="field">
            <FieldFacts contact={parts.contact}>
              {parts.place}
              <div data-pattern-region="quick" className="flex gap-2 empty:hidden">
                {parts.quick}
              </div>
            </FieldFacts>
            {fieldWork(parts, tab, strip)}
          </DetailColumns>
        </div>
      </PageBody>
      <FieldPosition desktop={false}>
        <div ref={dockRef} data-pattern-region="next" className="shrink-0 border-t px-4 py-2 empty:hidden">
          {placeholder}
        </div>
      </FieldPosition>
    </PageShell>
  );
}

function fieldWork(parts: FieldRecordParts, tab: FieldTab, strip: ReactNode) {
  const work = tab === 'work';
  return (
    <div className="flex min-w-0 flex-col gap-6 @7xl/detail:contents">
      <div data-pattern-region="main" className="min-w-0 space-y-5 @7xl/detail:row-span-2">
        {strip}
        <div data-field-tab="work" hidden={!work}>
          {parts.steps}
        </div>
        {parts.details && (
          <div data-field-tab="details" hidden={tab !== 'details'} className="space-y-6">
            <FieldPosition desktop={false}>{parts.contact}</FieldPosition>
            {parts.details}
          </div>
        )}
        {parts.order && (
          <div data-field-tab="order" hidden={tab !== 'order'} className="space-y-6">
            {parts.order}
          </div>
        )}
      </div>
      <div
        data-pattern-region="side"
        className={cn(
          work ? 'contents @7xl/detail:flex' : 'hidden',
          'min-w-0 flex-col gap-6 @7xl/detail:row-span-2',
        )}
      >
        {parts.photos}
        <div className="order-last">{parts.proofs}</div>
      </div>
      <div className={work ? 'record-fold min-w-0' : 'hidden'}>{parts.material}</div>
      <div className="order-last min-w-0 space-y-6 @7xl/detail:col-span-2">
        {parts.execution}
        {parts.time}
      </div>
    </div>
  );
}
