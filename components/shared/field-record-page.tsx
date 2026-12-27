'use client';

import { useLayoutEffect, useState } from 'react';
import { FieldPanel, FieldActionSlot, FieldNoticeSlot } from './field-record-slots';
import { PageTabs } from '@/components/ui/page-tabs';
import { FIELD_TABS, FieldRecordFrame, type FieldRecordParts, type FieldTab } from './field-record-frame';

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
