import type { ReactElement, ReactNode } from 'react';
import { Check, type LucideIcon } from 'lucide-react';

import { SectionTitle } from '@/components/shared/section-title';
import { StandaloneScreen, StandaloneTitle } from '@/components/shared/standalone-screen';
import { skeletonProps } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export type CheckoutWords = {
  title: string;
  lead: string;
  icon: LucideIcon;
  heading: string;
  detail: string;
  facts: readonly string[];
};

/** The bars of a wrapped text; the frame cuts off those below its last line. */
const BAR_WIDTHS = ['w-full', 'w-4/5', 'w-3/5', 'w-1/2'];

/** Unseen words under one 14 px bar per line, so the placeholder wraps where the words do. */
function WordsSkeleton({ children, line = 'h-5' }: { children: string; line?: 'h-5' | 'h-8' }): ReactElement {
  return (
    <span className="relative block w-fit overflow-hidden">
      <span className="invisible">{children}</span>
      <span className="absolute inset-0">
        {BAR_WIDTHS.map((width) => (
          <span key={width} className={cn('flex items-center', line)}>
            <span {...skeletonProps(cn('h-3.5', width))} />
          </span>
        ))}
      </span>
    </span>
  );
}

/**
 * A screen on the way to Stripe Checkout: one column with the title and one
 * flat section. While `loading`, the same frame holds the same words unseen, so
 * nothing moves when the screen arrives.
 */
export function CheckoutScreen({
  words,
  loading = false,
  children,
}: {
  words: CheckoutWords;
  loading?: boolean;
  /** The actions below the section's text, or their placeholders. */
  children: ReactNode;
}): ReactElement {
  const text = (value: string): ReactNode => (loading ? <WordsSkeleton>{value}</WordsSkeleton> : value);
  const icon = (Icon: LucideIcon, className?: string): ReactElement =>
    loading ? (
      <span {...skeletonProps(cn('size-4 shrink-0', className))} />
    ) : (
      <Icon className={cn('size-4 shrink-0 text-muted-foreground', className)} aria-hidden="true" />
    );

  return (
    <StandaloneScreen>
      <div className="w-full max-w-md" aria-hidden={loading || undefined}>
        <StandaloneTitle>
          {loading ? <WordsSkeleton line="h-8">{words.title}</WordsSkeleton> : words.title}
        </StandaloneTitle>
        <p className="mt-2 text-sm wrap-anywhere text-muted-foreground">{text(words.lead)}</p>
        <section aria-label={words.heading} className="mt-5.5">
          <SectionTitle as="h2" icon={icon(words.icon)} className="text-foreground">
            {text(words.heading)}
          </SectionTitle>
          <p className="mt-2 text-sm text-muted-foreground">{text(words.detail)}</p>
          {words.facts.length > 0 && (
            <ul className="mt-3.5 space-y-3 text-sm">
              {words.facts.map((fact) => (
                <li key={fact} className="flex gap-3">
                  {icon(Check, 'mt-0.5')}
                  <span>{text(fact)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-6 space-y-3">{children}</div>
        </section>
      </div>
    </StandaloneScreen>
  );
}
