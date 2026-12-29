'use client';

import { useLayoutEffect, useState, type ReactNode } from 'react';
import { PageTabs } from '@/components/ui/page-tabs';
import { useHydrated } from '@/hooks/use-hydrated';
import { useMediaQuery } from '@/hooks/use-media-query';
import { fieldEquipmentAnchor } from '@/lib/installed-equipment/types';
import { cn } from '@/lib/utils';
import {
  FieldActionSlot,
  FieldNoticeSlot,
  FieldHistorySlot,
  FieldPanel,
  type FieldTab,
} from './field-record-slots';
import { DetailColumns, FIELD_RECORD } from './detail-columns';
import { StandardRecordHeader, type PageBreadcrumb } from './page-header';
import { PageBody, PageShell } from './page-shell';

export type FieldSections = {
  path?: Required<PageBreadcrumb>[];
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

// A portal keeps its subtree when its host moves between the header and dock.
function fieldTargets() {
  if (typeof document === 'undefined') return null;
  const action = document.createElement('div');
  action.dataset.patternRegion = 'next';
  const notice = document.createElement('div');
  notice.className = 'mb-4 empty:hidden';
  const history = document.createElement('div');
  history.className = 'mb-6 empty:hidden';
  for (const host of [action, notice, history]) {
    // React installs a no-op click handler on portal hosts. Only their children are controls.
    host.role = 'presentation';
    // React never owns the host itself, so the wait for hydration leaves it out.
    host.dataset.portalHost = '';
  }
  function place(element: HTMLElement) {
    return (parent: HTMLDivElement | null) => {
      parent?.append(element);
    };
  }
  let focused: HTMLElement | null = null;
  function placeAction(parent: HTMLDivElement | null) {
    if (!parent) return;
    action.className = cn('shrink-0 empty:hidden', parent.dataset.dock !== undefined && 'border-t px-4 py-2');
    parent.append(action);
    focused?.focus({ preventScroll: true });
    focused = null;
    return () => {
      const current = document.activeElement;
      if (current instanceof HTMLElement && action.contains(current)) focused = current;
    };
  }
  return { action, notice, history, placeAction, placeNotice: place(notice), placeHistory: place(history) };
}

function useFieldAnchor(setTab: (tab: FieldTab) => void) {
  useLayoutEffect(() => {
    function reveal(hash: string) {
      const id = hash.slice(1);
      const equipment = id.startsWith(fieldEquipmentAnchor('')) ? document.getElementById('anlagen') : null;
      // A failed read has no card, or only a disabled copy of the last one.
      const target =
        equipment?.querySelector<HTMLElement>('[role="alert"]') ?? document.getElementById(id) ?? equipment;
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
    function follow(event: MouseEvent) {
      // Next Link can close the search dialog and use pushState without a hashchange.
      if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const link = event.composedPath().find((node) => node instanceof HTMLAnchorElement);
      if (
        link?.hash &&
        link.origin === location.origin &&
        link.pathname === location.pathname &&
        (!link.target || link.target === '_self') &&
        !link.hasAttribute('download')
      )
        reveal(link.hash);
    }
    const fromLocation = () => reveal(location.hash);
    fromLocation();
    document.addEventListener('click', follow);
    window.addEventListener('hashchange', fromLocation);
    return () => {
      document.removeEventListener('click', follow);
      window.removeEventListener('hashchange', fromLocation);
    };
  }, [setTab]);
}

/** The phone and the wide work tracks share the same live sections, even across a resize. */
export function FieldRecordFrame(parts: FieldSections & { summary: ReactNode }) {
  const desktop = useMediaQuery('(min-width: 72rem)');
  const [hosts] = useState(fieldTargets);
  const targets = useHydrated() ? hosts : null;
  const [tab, setTab] = useState<FieldTab>('work');
  useFieldAnchor(setTab);

  const frame = (
    <PageShell pattern="record-page">
      <PageBody className="p-0 sm:p-0">
        <div className={FIELD_RECORD.body}>
          <StandardRecordHeader
            field
            breadcrumbs={[
              ...(parts.path ?? [{ label: 'Aufträge', href: '/auftraege' }]),
              { label: 'Einsatz' },
            ]}
            actions={
              <>
                {parts.tools}
                {desktop && <div ref={targets?.placeAction} className="contents" />}
              </>
            }
          />

          {parts.summary}
          <div ref={targets?.placeNotice} className="contents" />
          <DetailColumns layout="field">
            <div className={`${FIELD_RECORD.visit} text-action @7xl/detail:contents`}>
              <div
                data-pattern-region={desktop ? 'facts' : undefined}
                className={desktop ? FIELD_RECORD.facts : undefined}
              >
                {parts.place}
                <div data-pattern-region="quick" className={`${FIELD_RECORD.quick} flex gap-2 empty:hidden`}>
                  {parts.quick}
                </div>
              </div>
              {desktop && parts.contact}
            </div>
            {fieldWork(
              parts,
              tab,
              desktop,
              targets?.placeHistory,
              <PageTabs label="Einsatz" value={tab} onChange={setTab} items={FIELD_TABS} />,
            )}
          </DetailColumns>
        </div>
      </PageBody>
      {!desktop && <div ref={targets?.placeAction} data-dock="" className="contents" />}
    </PageShell>
  );

  return (
    <FieldPanel.Provider value={tab}>
      <FieldNoticeSlot.Provider value={targets?.notice ?? null}>
        <FieldHistorySlot.Provider value={targets?.history ?? null}>
          <FieldActionSlot.Provider value={targets?.action ?? null}>{frame}</FieldActionSlot.Provider>
        </FieldHistorySlot.Provider>
      </FieldNoticeSlot.Provider>
    </FieldPanel.Provider>
  );
}

function fieldWork(
  parts: FieldSections,
  tab: FieldTab,
  desktop: boolean,
  history: React.Ref<HTMLDivElement> | undefined,
  strip: ReactNode,
) {
  // The wide grid spans the visit, contact, material and order reference.
  // In the narrow flex list material stays between photos and proofs.
  const work = tab === 'work';
  return (
    <div className="flex min-w-0 flex-col @7xl/detail:contents">
      <div className={cn('contents', FIELD_RECORD.work)}>
        <div data-pattern-region="main" className={FIELD_RECORD.strip}>
          {strip}
          {parts.details && (
            <div data-field-tab="details" hidden={tab !== 'details'} className="mt-5 space-y-6">
              {!desktop && <div className="space-y-4">{parts.contact}</div>}
              {parts.details}
            </div>
          )}
          {parts.order && (
            <div data-field-tab="order" hidden={tab !== 'order'} className="mt-5 space-y-6">
              {parts.order}
            </div>
          )}
        </div>
        <div data-field-tab="work" hidden={!work} className={FIELD_RECORD.steps}>
          {parts.steps}
        </div>
        <div
          data-field-tab="work"
          hidden={!work}
          data-pattern-region="side"
          className={cn(work ? 'contents @7xl/detail:flex' : 'hidden', 'min-w-0 flex-col @7xl/detail:mt-7')}
        >
          <div className="mt-6 @7xl/detail:mt-0">{parts.photos}</div>
          <div className="order-last mt-6">{parts.proofs}</div>
        </div>
      </div>
      <div
        data-field-tab="work"
        hidden={!work}
        className="mt-6 min-w-0 @7xl/detail:mt-0 @7xl/detail:border-l @7xl/detail:pl-9 @7xl/detail:pt-5.5"
      >
        <div className="@7xl/detail:border-t @7xl/detail:pt-5">{parts.material}</div>
      </div>
      <div className="order-last col-start-1 mt-6 min-w-0 space-y-6">
        {parts.execution}
        <div className={work ? 'contents' : 'hidden'} ref={history} />
        {parts.time}
      </div>
    </div>
  );
}
