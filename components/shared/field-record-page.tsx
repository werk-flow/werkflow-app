'use client';

import { useLayoutEffect, useState, type ReactNode } from 'react';
import { PageTabs } from '@/components/ui/page-tabs';
import { useHydrated } from '@/hooks/use-hydrated';
import { useMediaQuery } from '@/hooks/use-media-query';
import { fieldEquipmentAnchor } from '@/lib/installed-equipment/types';
import { FIELD_JOBS_BACK } from '@/lib/ui/nav-names';
import { cn } from '@/lib/utils';
import {
  FieldActionSlot,
  FieldNoticeSlot,
  FieldHistorySlot,
  FieldPanel,
  type FieldTab,
} from './field-record-slots';
import { DetailColumns } from './detail-columns';
import { RecordHeading, StandardRecordHeader } from './page-header';
import { PageBody, PageShell } from './page-shell';
import { RecordTitle } from './record-title';

type FieldSections = {
  /** Names the page for the tests. */
  'data-testid'?: string;
  /** The project a job belongs to: its page is the way back. */
  project?: { name: string; href: string } | null;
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
export function FieldRecordPage({
  title,
  status,
  goal,
  ...parts
}: FieldSections & { title: string; status: ReactNode; goal: ReactNode }) {
  const desktop = useMediaQuery('(min-width: 72rem)');
  const [hosts] = useState(fieldTargets);
  const targets = useHydrated() ? hosts : null;
  const [tab, setTab] = useState<FieldTab>('work');
  useFieldAnchor(setTab);

  const frame = (
    <PageShell pattern="record-page" data-testid={parts['data-testid']}>
      <PageBody className="p-0 sm:p-0">
        <div className="record-body mx-auto px-4 wrap-anywhere sm:px-6 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
          <StandardRecordHeader
            breadcrumbs={[
              FIELD_JOBS_BACK,
              ...(parts.project ? [{ label: parts.project.name, href: parts.project.href }] : []),
              { label: 'Einsatz' },
            ]}
            actions={desktop && <div ref={targets?.placeAction} className="contents" />}
          />

          <div className="record-summary mb-4.5 flow-root pt-3 md:pt-0">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-action font-medium">{status}</div>
            <RecordHeading standard>
              <RecordTitle title={title} />
            </RecordHeading>
            {goal && <div className="mt-1 text-action whitespace-pre-wrap text-muted-foreground">{goal}</div>}
            {/* Beside the phone's back link and title there is no room for a labelled button. */}
            {parts.tools && <div className="mt-2 empty:hidden">{parts.tools}</div>}
          </div>
          <div ref={targets?.placeNotice} className="contents" />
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
        <div className={work ? 'contents' : 'hidden'} ref={history} />
        {parts.time}
      </div>
    </div>
  );
}
