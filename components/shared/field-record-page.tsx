import type { ReactNode } from 'react';
import {
  FieldFacts,
  FieldHost,
  FieldPhoneContact,
  FieldProvider,
  FieldStrip,
  FieldTabPanel,
} from './field-record-slots';
import { DetailColumns } from './detail-columns';
import { StandardRecordHeader, RecordHeading } from './page-header';
import { PageBody, PageShell } from './page-shell';
import { RecordTitle } from './record-title';

type FieldRecordParts = {
  title: string;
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
export function FieldRecordPage(parts: FieldRecordParts) {
  return (
    <FieldProvider contact={parts.contact}>
      <PageShell pattern="record-page">
        <PageBody className="p-0 sm:p-0">
          <div className="record-body mx-auto px-4 wrap-anywhere sm:px-6 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
            <StandardRecordHeader
              breadcrumbs={[{ label: 'Aufträge', href: '/auftraege' }, { label: 'Einsatz' }]}
              actions={
                <>
                  {parts.tools}
                  <FieldHost name="header" />
                </>
              }
            />
            <div className="record-summary mb-4.5 flow-root pt-3 md:pt-0">
              <div className="mb-2 flex flex-wrap items-center gap-2 text-action font-medium">
                {parts.status}
              </div>
              <RecordHeading standard>
                <RecordTitle title={parts.title} />
              </RecordHeading>
              {parts.goal && (
                <div className="mt-1 text-action whitespace-pre-wrap text-muted-foreground">{parts.goal}</div>
              )}
            </div>
            <FieldHost name="notice" />
            <DetailColumns layout="field">
              <FieldFacts>
                {parts.place}
                <div data-pattern-region="quick" className="flex gap-2 empty:hidden">
                  {parts.quick}
                </div>
              </FieldFacts>
              {fieldWork(parts)}
            </DetailColumns>
          </div>
        </PageBody>
        <FieldHost name="dock" />
      </PageShell>
    </FieldProvider>
  );
}

function fieldWork(parts: FieldRecordParts) {
  return (
    <div className="flex min-w-0 flex-col gap-6 @7xl/detail:contents">
      <div data-pattern-region="main" className="min-w-0 space-y-5 @7xl/detail:row-span-2">
        <FieldStrip />
        <FieldTabPanel tab="work">{parts.steps}</FieldTabPanel>
        <FieldTabPanel tab="details" className="space-y-6">
          <FieldPhoneContact />
          {parts.details}
        </FieldTabPanel>
        <FieldTabPanel tab="order" className="space-y-6">
          {parts.order}
        </FieldTabPanel>
      </div>
      <FieldTabPanel
        tab="work"
        side
        className="contents min-w-0 flex-col gap-6 @7xl/detail:row-span-2 @7xl/detail:flex"
      >
        {parts.photos}
        <div className="order-last">{parts.proofs}</div>
      </FieldTabPanel>
      <FieldTabPanel tab="work" className="record-fold min-w-0">
        {parts.material}
      </FieldTabPanel>
      <div className="order-last min-w-0 space-y-6 @7xl/detail:col-span-2">
        {parts.execution}
        {parts.time}
      </div>
    </div>
  );
}
