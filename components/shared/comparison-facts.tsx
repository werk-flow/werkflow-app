'use client';

import { useLayoutEffect, useRef, type ReactNode } from 'react';

/** PageBody already ends above the dock. Its header scrolls away, so the available
 * height grows until the facts reach the top. Measure the same box after a resize. */
export function ComparisonFacts({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const facts = ref.current;
    const track = facts?.parentElement;
    const body = facts?.closest<HTMLElement>('[data-page-body]');
    if (!facts || !body || !track) return;
    const fit = () => {
      const sticky = getComputedStyle(facts).position === 'sticky';
      if (!sticky) {
        facts.style.maxHeight = '';
        facts.removeAttribute('tabindex');
        return;
      }
      const page = body.getBoundingClientRect();
      // The form itself can size the track, so its bottom reflects the previous cap.
      const room = page.bottom - Math.max(page.top, track.getBoundingClientRect().top);
      facts.style.maxHeight = `${Math.max(0, room)}px`;
      if (facts.tabIndex !== 0) facts.tabIndex = 0;
    };
    const observer = new ResizeObserver(fit);
    observer.observe(body);
    observer.observe(track);
    for (const element of body.querySelectorAll('[data-page-header], .record-summary'))
      observer.observe(element);
    body.addEventListener('scroll', fit);
    fit();
    return () => {
      body.removeEventListener('scroll', fit);
      observer.disconnect();
    };
  }, []);
  return (
    <div className="record-track contents self-stretch">
      {/* Extend the sticky track through the record body's bottom padding. */}
      <div className="record-facts min-w-0 self-stretch @4xl/detail:-mb-10" style={{ order: 0 }}>
        <div
          ref={ref}
          role="region"
          aria-label="Angaben"
          data-pattern-region="facts"
          className="record-stack gap-6 focus-surface @4xl/detail:sticky @4xl/detail:top-0 @4xl/detail:overflow-y-auto scroll-pb-24 [&_form>[data-pattern-region=actions]]:sticky [&_form>[data-pattern-region=actions]]:bottom-0 [&_form>[data-pattern-region=actions]]:bg-background [&_form>[data-pattern-region=actions]]:pb-3"
        >
          {children}
        </div>
      </div>
    </div>
  );
}
