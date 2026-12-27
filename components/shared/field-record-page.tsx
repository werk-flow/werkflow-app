'use client';

import { useLayoutEffect, useState, type ReactNode, type Ref } from 'react';
import { FieldPanel, FieldActionSlot, FieldNoticeSlot } from './field-record-slots';
import { PageTabs } from '@/components/ui/page-tabs';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';
import { DetailColumns } from './detail-columns';
import { StandardRecordHeader, RecordHeading } from './page-header';
import { PageBody, PageShell } from './page-shell';
import { RecordTitle } from './record-title';

export type FieldTab = 'work' | 'details' | 'order';
export const FIELD_TABS: readonly { value: FieldTab; label: string }[] = [
  { value: 'work', label: 'Arbeitsnachweis' },
  { value: 'details', label: 'Details' },
  { value: 'order', label: 'Auftrag' },
];

type FieldRecordParts = {
  title: string | null;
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
  nextRef,
  noticeRef,
  placeholder,
}: {
  parts: FieldRecordParts;
  tab: FieldTab;
  strip: ReactNode;
  noticeRef?: Ref<HTMLDivElement>;
  nextRef?: Ref<HTMLDivElement>;
  placeholder?: ReactNode;
}) {
  const desktop = useMediaQuery('(min-width: 72rem)');
  const next = (
    <div
      ref={nextRef}
      data-pattern-region="next"
      className={cn('shrink-0 empty:hidden', !desktop && 'border-t px-4 py-2')}
    >
      {placeholder}
    </div>
  );
  return (
    <PageShell pattern="record-page">
      <PageBody className="p-0 sm:p-0">
        <div className="record-body mx-auto px-4 wrap-anywhere sm:px-6 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
          <StandardRecordHeader
            breadcrumbs={[{ label: 'Aufträge', href: '/auftraege' }, { label: 'Einsatz' }]}
            actions={
              <>
                {parts.tools}
                {desktop && next}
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
          <div ref={noticeRef} className="mb-4 empty:hidden" />
          <DetailColumns layout="field">
            <div
              data-pattern-region={desktop ? 'facts' : undefined}
              className="min-w-0 space-y-3 text-action max-md:mb-5 @4xl/detail:col-start-2 @4xl/detail:row-start-1 @4xl/detail:border-l @4xl/detail:pl-7 @7xl/detail:col-start-3"
            >
              {parts.place}
              <div data-pattern-region="quick" className="flex gap-2 empty:hidden">
                {parts.quick}
              </div>
              {parts.contact}
            </div>
            {fieldWork(parts, tab, strip)}
          </DetailColumns>
        </div>
      </PageBody>
      {!desktop && next}
    </PageShell>
  );
}

function fieldWork(parts: FieldRecordParts, tab: FieldTab, strip: ReactNode) {
  const work = tab === 'work';
  return (
    <div className="flex min-w-0 flex-col gap-6 @4xl/detail:col-start-1 @4xl/detail:row-start-1 @4xl/detail:pr-9 @7xl/detail:contents">
      <div
        data-pattern-region="main"
        className="min-w-0 space-y-5 @7xl/detail:col-start-1 @7xl/detail:row-span-2 @7xl/detail:pr-12"
      >
        {strip}
        <div data-field-tab="work" hidden={!work}>
          {parts.steps}
        </div>
        <div data-field-tab="details" hidden={tab !== 'details'} className="space-y-6">
          {parts.details}
        </div>
        <div data-field-tab="order" hidden={tab !== 'order'} className="space-y-6">
          {parts.order}
        </div>
      </div>
      <div
        data-pattern-region="side"
        className={cn(
          work ? 'contents @7xl/detail:block' : 'hidden',
          'min-w-0 @7xl/detail:col-start-2 @7xl/detail:row-span-2 @7xl/detail:space-y-6 @7xl/detail:pr-12',
        )}
      >
        {parts.photos}
        <div className="order-2">{parts.proofs}</div>
      </div>
      <div
        hidden={!work}
        className="order-1 min-w-0 @7xl/detail:col-start-3 @7xl/detail:row-start-2 @7xl/detail:border-l @7xl/detail:pt-6 @7xl/detail:pl-7"
      >
        {parts.material}
      </div>
      <div className="order-last min-w-0 space-y-6 @7xl/detail:col-span-2 @7xl/detail:pt-6 @7xl/detail:pr-12">
        {parts.execution}
        {parts.time}
      </div>
    </div>
  );
}

export function FieldRecordPage(parts: FieldRecordParts) {
  const [tab, setTab] = useState<FieldTab>('work');
  const [notice, setNotice] = useState<HTMLDivElement | null>(null);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    function reveal() {
      const target = document.getElementById(location.hash.slice(1));
      if (!target) return;
      const panel = target.closest('[data-field-tab]')?.getAttribute('data-field-tab');
      if (panel === 'details' || panel === 'order' || panel === 'work') setTab(panel);
      requestAnimationFrame(() => {
        if (!target.isConnected) return;
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'start' });
      });
    }
    function repeat(event: MouseEvent) {
      const link = event.target instanceof Element && event.target.closest('a');
      if (link && link.hash && link.href === location.href) reveal();
    }
    reveal();
    document.addEventListener('click', repeat);
    window.addEventListener('hashchange', reveal);
    return () => {
      document.removeEventListener('click', repeat);
      window.removeEventListener('hashchange', reveal);
    };
  }, []);
  return (
    <FieldPanel.Provider value={tab}>
      <FieldNoticeSlot.Provider value={notice}>
        <FieldActionSlot.Provider value={host}>
          <FieldRecordFrame
            parts={parts}
            tab={tab}
            noticeRef={setNotice}
            nextRef={setHost}
            strip={<PageTabs label="Einsatz" value={tab} onChange={setTab} items={FIELD_TABS} />}
          />
        </FieldActionSlot.Provider>
      </FieldNoticeSlot.Provider>
    </FieldPanel.Provider>
  );
}
