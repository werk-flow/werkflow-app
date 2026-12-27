'use client';

import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { PageTabs } from '@/components/ui/page-tabs';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';

type FieldTab = 'work' | 'details' | 'order';
const FIELD_TABS: readonly { value: FieldTab; label: string }[] = [
  { value: 'work', label: 'Arbeitsnachweis' },
  { value: 'details', label: 'Details' },
  { value: 'order', label: 'Auftrag' },
];

const FieldPanel = createContext<FieldTab | null>(null);
export const FieldNoticeSlot = createContext<HTMLElement | null>(null);
export const FieldStale = createContext(false);
export const FieldActionSlot = createContext<HTMLElement | null | undefined>(undefined);

export function useFieldTab() {
  return useContext(FieldPanel);
}

/** Undefined keeps the original inline action. A missing or stale field slot offers no action. */
export function FieldNext({ children, active = true }: { children: ReactNode; active?: boolean }) {
  const host = useContext(FieldActionSlot);
  const stale = useContext(FieldStale);
  if (!active || host === undefined) return children;
  return !stale && host && createPortal(children, host);
}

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

const Placement = createContext<{
  desktop: boolean;
  refs: ReturnType<typeof makeFieldRefs>;
  contact: ReactNode;
} | null>(null);
const SelectTab = createContext<((tab: FieldTab) => void) | null>(null);

export function FieldProvider({ children, contact }: { children: ReactNode; contact: ReactNode }) {
  const desktop = useMediaQuery('(min-width: 72rem)');
  const [targets, setTargets] = useState<FieldTargets | null>(null);
  const [refs] = useState(() => makeFieldRefs(setTargets));
  const placement = useMemo(() => ({ desktop, refs, contact }), [desktop, refs, contact]);
  const [tab, setTab] = useState<FieldTab>('work');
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
    <Placement.Provider value={placement}>
      <SelectTab.Provider value={setTab}>
        <FieldPanel.Provider value={tab}>
          <FieldNoticeSlot.Provider value={targets?.notice ?? null}>
            <FieldActionSlot.Provider value={targets?.action ?? null}>{children}</FieldActionSlot.Provider>
          </FieldNoticeSlot.Provider>
        </FieldPanel.Provider>
      </SelectTab.Provider>
    </Placement.Provider>
  );
}

export function FieldStrip() {
  const tab = useFieldTab();
  const select = useContext(SelectTab);
  return tab && select && <PageTabs label="Einsatz" value={tab} onChange={select} items={FIELD_TABS} />;
}

export function FieldTabPanel({
  tab,
  children,
  className,
  side,
}: {
  tab: FieldTab;
  children: ReactNode;
  className?: string;
  side?: boolean;
}) {
  const hidden = useFieldTab() !== tab;
  return (
    <div
      data-field-tab={tab}
      data-pattern-region={side ? 'side' : undefined}
      hidden={hidden}
      className={hidden ? 'hidden' : className}
    >
      {children}
    </div>
  );
}

export function FieldHost({ name }: { name: 'notice' | 'header' | 'dock' }) {
  const placement = useContext(Placement);
  if (!placement) return null;
  const {
    desktop,
    refs: { action, notice },
  } = placement;
  if (name === 'notice') return <div ref={notice} className="mb-4 empty:hidden" />;
  if ((name === 'header') !== desktop) return null;
  return (
    <div
      ref={action}
      data-pattern-region="next"
      className={cn('shrink-0 empty:hidden', !desktop && 'border-t px-4 py-2')}
    />
  );
}

export function FieldPhoneContact() {
  const placement = useContext(Placement);
  return placement && !placement.desktop && placement.contact;
}

export function FieldFacts({ children }: { children: ReactNode }) {
  const placement = useContext(Placement);
  const desktop = placement?.desktop;
  return (
    <div
      data-pattern-region={desktop ? 'facts' : undefined}
      className={cn('col-start-[-2] row-start-1 min-w-0 space-y-3 text-action', desktop && 'border-l pl-6')}
    >
      {children}
      {desktop && placement.contact}
    </div>
  );
}
