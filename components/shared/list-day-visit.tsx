import { ArrowUpRight, MapPin, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useRef, type ReactNode } from 'react';

import { statusMarkColor } from '@/components/auftraege/status-classes';
import { FieldNext } from '@/components/shared/field-record-slots';
import { PreviewTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { LiveDot } from '@/components/ui/live-dot';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';

/** Keeps the keyboard on a control that changes its place with the width: CSS can hide the old one before it goes. */
function useKeptFocus() {
  const kept = useRef(false);
  return useCallback((node: HTMLElement | null) => {
    if (!node) return undefined;
    let hidden = false;
    if (kept.current && document.activeElement === document.body) node.focus();
    node.addEventListener('blur', () => (hidden = !node.checkVisibility()));
    return () => {
      kept.current = hidden || document.activeElement === node;
    };
  }, []);
}

/**
 * The visit that runs now. Its one action stands in the panel, on a phone in the day's dock under the
 * visit's title.
 */
export function ListDayVisit({
  status,
  time,
  title,
  work,
  place,
  shortcuts,
  open,
}: {
  status: ReactNode;
  time: string;
  title: string;
  work: string;
  place: string | null;
  /** The ways to the site and to its contact, as far as they are known. */
  shortcuts: readonly { icon: LucideIcon; label: string; href: string | null }[];
  open: { href: string; label: string; caption: string };
}) {
  const desktop = useMediaQuery('(min-width: 48rem)');
  const action = useKeptFocus();
  const known = shortcuts.flatMap(({ href, ...shortcut }) => (href ? [{ ...shortcut, href }] : []));
  return (
    <section
      className="rounded-lg bg-panel text-action wrap-anywhere"
      style={{
        paddingInline: 'clamp(calc(var(--spacing) * 4), 2.25cqw, calc(var(--spacing) * 5))',
        paddingBlock: 'clamp(calc(var(--spacing) * 4), 2cqw, calc(var(--spacing) * 4.5))',
      }}
    >
      <div
        className={cn(
          'mb-2 flex flex-wrap items-center gap-2 font-semibold',
          statusMarkColor('clockActivitySentence', 'active'),
        )}
      >
        {status}
        <span className="tabular-nums">{time}</span>
      </div>
      <PreviewTitle>{title}</PreviewTitle>
      {work && <p className="mt-0.5">{work}</p>}
      {place && (
        <p className="mt-0.5 flex items-center gap-1.5 text-muted-foreground">
          <MapPin aria-hidden size="calc(var(--spacing) * 3.75)" className="shrink-0" />
          {place}
        </p>
      )}
      {known.length > 0 && (
        <div className="mt-3.5 flex flex-wrap gap-2">
          {known.map(({ icon: Icon, label, href }) => (
            <Button key={label} asChild variant="outline" className="flex-1">
              <a href={href}>
                <Icon aria-hidden />
                {label}
              </a>
            </Button>
          ))}
        </div>
      )}
      <FieldNext active={!desktop}>
        {!desktop && (
          <div className="mb-2 flex items-center gap-2 text-action text-muted-foreground">
            <LiveDot />
            <span className="truncate">{open.caption}</span>
          </div>
        )}
        <Button asChild size={desktop ? 'touch' : 'form-submit'} className={desktop ? 'mt-3.5' : undefined}>
          <Link ref={action} href={open.href} prefetch={false}>
            <ArrowUpRight aria-hidden />
            {open.label}
          </Link>
        </Button>
      </FieldNext>
    </section>
  );
}
