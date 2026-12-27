'use client';

import { useLayoutEffect, useState, useMemo } from 'react';
import { FieldPanel, FieldActionSlot, FieldNoticeSlot } from './field-record-slots';
import { PageTabs } from '@/components/ui/page-tabs';
import { FieldRecordFrame, type FieldRecordParts } from './field-record-frame';
export type FieldTab = 'work' | 'details' | 'order';
const FIELD_TABS: readonly { value: FieldTab; label: string }[] = [
  { value: 'work', label: 'Arbeitsnachweis' },
  { value: 'details', label: 'Details' },
  { value: 'order', label: 'Auftrag' },
];

export function FieldRecordPage(parts: FieldRecordParts) {
  const [tab, setTab] = useState<FieldTab>('work');
  const [notice, setNotice] = useState<HTMLDivElement | null>(null);
  // A media change can unmount the dock after the header ref has already attached.
  const [header, setHeader] = useState<HTMLDivElement | null>(null);
  const [dock, setDock] = useState<HTMLDivElement | null>(null);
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
  // Mounting the targets updates the two portals without rendering the tab strip again.
  const frame = useMemo(
    () => (
      <FieldRecordFrame
        parts={parts}
        tab={tab}
        noticeRef={setNotice}
        headerRef={setHeader}
        dockRef={setDock}
        strip={<PageTabs label="Einsatz" value={tab} onChange={setTab} items={FIELD_TABS} />}
      />
    ),
    [parts, tab],
  );
  return (
    <FieldPanel.Provider value={tab}>
      <FieldNoticeSlot.Provider value={notice}>
        <FieldActionSlot.Provider value={header ?? dock}>{frame}</FieldActionSlot.Provider>
      </FieldNoticeSlot.Provider>
    </FieldPanel.Provider>
  );
}
