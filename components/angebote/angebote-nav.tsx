'use client';

import { useLayoutEffect, useRef, type ReactElement } from 'react';

import { ANGEBOTE_NAV_ITEMS } from '@/components/angebote/angebote-navigation';
import { AreaNav } from '@/components/shared/area-nav';

/** The strip's scroll offset and keyboard position, handed to the strip that replaces it in the same commit. */
let handover: { left: number; href: string | null } | null = null;

const stripOf = (root: HTMLElement | null) => root?.querySelector('[data-scroll-region="area-nav"]') ?? null;

/**
 * The area's route links. The offer list and each catalog own their page header, so the strip mounts
 * again on the way between them. It keeps its scroll offset and the link a keyboard user stands on.
 */
export function AngeboteNav(): ReactElement {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const strip = stripOf(root.current);
    if (!strip) return;
    if (handover) {
      const { left, href } = handover;
      strip.scrollLeft = left;
      strip.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const link = href && strip.querySelector<HTMLElement>(`a[href="${href}"]`);
      if (link) link.focus({ preventScroll: true });
    }
    return () => {
      const link = strip.querySelector('a:focus-visible');
      handover = { left: strip.scrollLeft, href: link?.getAttribute('href') ?? null };
      // Only the strip of the same commit takes it: a later visit starts fresh.
      queueMicrotask(() => {
        handover = null;
      });
    };
  }, []);
  return (
    <div ref={root}>
      <AreaNav items={ANGEBOTE_NAV_ITEMS} ariaLabel="Angebotsbereiche" />
    </div>
  );
}
