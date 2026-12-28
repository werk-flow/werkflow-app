'use client';

import * as React from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';

import { INTERACTIVE_TAB, tabStripClass } from '@/components/ui/page-tab-classes';
import { pageTabOrderClass, type PageTabOrder } from '@/components/ui/page-tab-label';
import { cn } from '@/lib/utils';
import { useHydrated } from '@/hooks/use-hydrated';
import { scrollRegion } from '@/components/ui/scroll-region';
import { inlineScrollDelta } from '@/lib/ui/tab-strip-scroll';

/** False when the tab set switches a view or a filter without `TabsContent` panels. */
const TabsPanelsContext = React.createContext(true);

/**
 * `panels={false}` marks a tab set that filters a list or switches a view
 * without `TabsContent` panels (Anfragen status, the calendar views): its tabs
 * then point at no panel, instead of at panel ids that never exist (axe
 * `aria-valid-attr-value`). `lib/ui/tabs-panels.test.ts` requires the prop on
 * every tab set that renders no panel.
 */
function Tabs({
  className,
  panels = true,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root> & { panels?: boolean }) {
  return (
    <TabsPanelsContext.Provider value={panels}>
      <TabsPrimitive.Root data-slot="tabs" className={cn('flex flex-col gap-2', className)} {...props} />
    </TabsPanelsContext.Provider>
  );
}

function TabsList({
  viewSwitch,
  ...props
}: Omit<React.ComponentProps<typeof TabsPrimitive.List>, 'className' | 'style'> & { viewSwitch?: boolean }) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      {...scrollRegion('tab-strip')}
      className={cn(tabStripClass(viewSwitch), 'overflow-x-auto [scrollbar-width:none]')}
      {...props}
    />
  );
}

/** Scrolls the trigger's strip sideways until the trigger is visible; the page does not move. */
function revealInStrip(trigger: HTMLElement): void {
  if (trigger.dataset.state !== 'active') return;
  const strip = trigger.closest<HTMLElement>('[data-slot="tabs-list"]');
  if (!strip) return;
  strip.scrollLeft += inlineScrollDelta(strip.getBoundingClientRect(), trigger.getBoundingClientRect());
}

/**
 * A tab strip keeps its active tab in view: when a trigger is active on mount,
 * becomes active later (a click, a key, a URL) or its strip narrows (a
 * rotated phone, a narrower window), its strip scrolls to it.
 */
function keepActiveTriggerInView(trigger: HTMLButtonElement | null): (() => void) | undefined {
  if (!trigger) return undefined;
  revealInStrip(trigger);
  const observer = new MutationObserver(() => revealInStrip(trigger));
  observer.observe(trigger, { attributes: true, attributeFilter: ['data-state'] });
  const strip = trigger.closest<HTMLElement>('[data-slot="tabs-list"]');
  const resizeObserver = new ResizeObserver(() => revealInStrip(trigger));
  if (strip) resizeObserver.observe(strip);
  return () => {
    observer.disconnect();
    resizeObserver.disconnect();
  };
}

function TabsTrigger({
  disabled,
  phoneLast = false,
  ...props
}: Omit<React.ComponentProps<typeof TabsPrimitive.Trigger>, 'ref' | 'className' | 'style'> & PageTabOrder) {
  const hydrated = useHydrated();
  const panels = React.useContext(TabsPanelsContext);
  return (
    <TabsPrimitive.Trigger
      ref={keepActiveTriggerInView}
      data-slot="tabs-trigger"
      // The tab's stable value names it for the rendered audit's tab inventory.
      data-value={props.value}
      disabled={disabled || !hydrated}
      className={cn(
        INTERACTIVE_TAB,
        'disabled:pointer-events-none disabled:opacity-50',
        "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        pageTabOrderClass({ phoneLast }),
      )}
      {...props}
      {...(panels ? {} : { 'aria-controls': undefined })}
    />
  );
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn('flex-1 outline-none', className)}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
