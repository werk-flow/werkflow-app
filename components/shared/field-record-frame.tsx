'use client';

import { useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { PageTabs } from '@/components/ui/page-tabs';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';
import { FieldActionSlot, FieldNoticeSlot, FieldPanel, type FieldTab } from './field-record-slots';
import { DetailColumns } from './detail-columns';
import { StandardRecordHeader } from './page-header';
import { PageBody, PageShell } from './page-shell';

export type FieldSections = {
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

const FIELD_TABS: readonly { value: FieldTab; label: string }[] = [
  { value: 'work', label: 'Arbeitsnachweis' },
  { value: 'details', label: 'Details' },
  { value: 'order', label: 'Auftrag' },
];

type FieldTargets = { action: HTMLElement; notice: HTMLElement };

// The second mount publishes the pair once. Header and dock trade places on
// resize, so releasing an older target must leave its replacement alone.
function makeFieldRefs(publish: (targets: FieldTargets) => void) {
  const nodes: Partial<FieldTargets> = {};
  function register(key: keyof FieldTargets) {
    return (node: HTMLDivElement | null) => {
      if (!node) return;
      nodes[key] = node;
      const { action, notice } = nodes;
      if (action && notice) publish({ action, notice });
      return () => {
        if (nodes[key] === node) delete nodes[key];
      };
    };
  }
  return { action: register('action'), notice: register('notice') };
}

function useFieldAnchor(setTab: (tab: FieldTab) => void) {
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
  }, [setTab]);
}

/** The phone and the wide work tracks share the same live sections, even across a resize. */
export function FieldRecordFrame(parts: FieldSections & { summary: ReactNode }) {
  const desktop = useMediaQuery('(min-width: 72rem)');
  const [targets, setTargets] = useState<FieldTargets | null>(null);
  const [{ action, notice }] = useState(() => makeFieldRefs(setTargets));
  const [tab, setTab] = useState<FieldTab>('work');
  useFieldAnchor(setTab);

  // Publishing the portal targets must not rebuild the frame and tab strip.
  const frame = useMemo(
    () => (
      <PageShell pattern="record-page">
        <PageBody className="p-0 sm:p-0">
          <div className="record-body mx-auto px-4 wrap-anywhere sm:px-6 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
            <StandardRecordHeader
              breadcrumbs={[{ label: 'Aufträge', href: '/auftraege' }, { label: 'Einsatz' }]}
              actions={
                <>
                  {parts.tools}
                  {desktop && (
                    <div ref={action} data-pattern-region="next" className="shrink-0 empty:hidden" />
                  )}
                </>
              }
            />

            {parts.summary}
            <div ref={notice} className="mb-4 empty:hidden" />
            <DetailColumns layout="field">
              <div
                data-pattern-region={desktop ? 'facts' : undefined}
                className={cn(
                  'col-start-[-2] row-start-1 min-w-0 space-y-3 text-action',
                  desktop && 'border-l pl-6',
                )}
              >
                {parts.place}
                <div data-pattern-region="quick" className="flex gap-2 empty:hidden">
                  {parts.quick}
                </div>
                {desktop && parts.contact}
              </div>
              {fieldWork(
                parts,
                tab,
                desktop,
                <PageTabs label="Einsatz" value={tab} onChange={setTab} items={FIELD_TABS} />,
              )}
            </DetailColumns>
          </div>
        </PageBody>
        {!desktop && (
          <div ref={action} data-pattern-region="next" className="shrink-0 border-t px-4 py-2 empty:hidden" />
        )}
      </PageShell>
    ),
    [parts, tab, desktop, action, notice],
  );

  return (
    <FieldPanel.Provider value={tab}>
      <FieldNoticeSlot.Provider value={targets?.notice ?? null}>
        <FieldActionSlot.Provider value={targets?.action ?? null}>{frame}</FieldActionSlot.Provider>
      </FieldNoticeSlot.Provider>
    </FieldPanel.Provider>
  );
}

function fieldWork(parts: FieldSections, tab: FieldTab, desktop: boolean, strip: ReactNode) {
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
            {!desktop && parts.contact}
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
        data-field-tab="work"
        hidden={!work}
        data-pattern-region="side"
        className={cn(
          work ? 'contents @7xl/detail:flex' : 'hidden',
          'min-w-0 flex-col gap-6 @7xl/detail:row-span-2',
        )}
      >
        {parts.photos}
        <div className="order-last">{parts.proofs}</div>
      </div>
      <div data-field-tab="work" hidden={!work} className={work ? 'record-fold min-w-0' : 'hidden'}>
        {parts.material}
      </div>
      <div className="order-last min-w-0 space-y-6 @7xl/detail:col-span-2">
        {parts.execution}
        {parts.time}
      </div>
    </div>
  );
}
