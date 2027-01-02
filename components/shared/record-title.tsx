'use client';

import { ChevronRight } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useOrganization } from '@/components/organization/organization-context';
import { PlainButton } from '@/components/ui/plain-button';
import { skeletonProps } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/** The page's loading view when it is not the usual one: a `form`, or a record that is `waiting` for a decision. */
type PreviewShape = 'form' | 'waiting';
type Preview = { href: string; title: string; orgId: string; shape?: PreviewShape | undefined };
const PreviewContext = createContext<Preview | null>(null);
const RememberContext = createContext<((href: string, title: string, shape?: PreviewShape) => void) | null>(
  null,
);

/** Only the list's own navigation can supply a first frame, within its organization and route layout. */
export function RecordNavigation({ children }: { children: ReactNode }) {
  const { activeOrgId, isSwitchingOrg } = useOrganization();
  const [preview, setPreview] = useState<Preview | null>(null);
  const pathname = usePathname();
  const current =
    !isSwitchingOrg && preview?.orgId === activeOrgId && preview.href === pathname ? preview : null;
  function remember(href: string, title: string, shape?: PreviewShape) {
    if (activeOrgId && !isSwitchingOrg) setPreview({ href, title, orgId: activeOrgId, shape });
  }
  // The list sets the selection before the route changes. Discard it on any other navigation.
  const [previousPath, setPreviousPath] = useState(pathname);
  if (previousPath !== pathname) setPreviousPath(pathname);
  if (preview && (isSwitchingOrg || preview.orgId !== activeOrgId || (previousPath !== pathname && !current)))
    setPreview(null);
  return (
    <RememberContext.Provider value={remember}>
      <PreviewContext.Provider value={current}>{children}</PreviewContext.Provider>
    </RememberContext.Provider>
  );
}

export function useRecordNavigation() {
  return useContext(RememberContext);
}

/** What the control that opened this page said about it, for a loading view of another shape. */
export function useRecordPreview() {
  return useContext(PreviewContext);
}

function ExpandableTitle({ title }: { title: string }) {
  const label = useRef<HTMLSpanElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const node = label.current;
    if (!node || expanded) return;
    const measure = () => {
      // Glyphs can extend past the line box. Only another line warrants a disclosure.
      const line = Number.parseFloat(getComputedStyle(node).lineHeight);
      setCut(Math.round(node.scrollHeight / line) > Math.round(node.clientHeight / line));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [cut, expanded, title]);
  const text = (
    <span
      ref={label}
      className={cn('min-w-0 flex-1 wrap-anywhere', expanded ? 'block' : 'line-clamp-2 md:line-clamp-1')}
    >
      {title}
    </span>
  );
  if (!cut) return text;
  return (
    <PlainButton
      aria-expanded={expanded}
      className="flex w-full items-start gap-2 text-left"
      onClick={() => setExpanded(!expanded)}
    >
      {text}
      {/* ChevronDown here duplicates list controls in the Arbeitsvorlagen prefetch. */}
      <ChevronRight
        aria-hidden
        className={cn('mt-1 size-5 shrink-0', expanded ? 'rotate-270' : 'rotate-90')}
      />
    </PlainButton>
  );
}

/** Without a title the placeholder leaves room for two lines on a phone, or for one with `short`. */
export function RecordTitle({ title, short }: { title: string | null; short?: boolean | undefined }) {
  const preview = useContext(PreviewContext);
  const name = title ?? preview?.title;
  return name ? (
    <ExpandableTitle key={name} title={name} />
  ) : (
    <span className={cn('block md:h-8', short ? 'h-7' : 'h-14')}>
      <span {...skeletonProps('block h-7 w-64 max-w-full md:h-8')} />
    </span>
  );
}
