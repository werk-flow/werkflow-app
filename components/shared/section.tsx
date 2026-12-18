import type { ReactElement, ReactNode } from 'react';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import { EmptyState, type EmptyStateProps } from '@/components/ui/empty-state';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export type RegionState =
  | { kind: 'ready'; content: ReactNode }
  | { kind: 'loading'; skeleton?: ReactElement }
  | { kind: 'empty'; empty: EmptyStateProps }
  | { kind: 'failed'; message: string; detail?: string; retry?: () => void | Promise<unknown> };

/** A read keeps its frame and replaces only the region it owns. */
export function RegionContent({ state }: { state: RegionState }) {
  switch (state.kind) {
    case 'ready':
      return state.content;
    case 'empty':
      return <EmptyState {...state.empty} />;
    case 'failed':
      return state.retry ? (
        <SectionError title={state.message} onRetry={state.retry}>
          {state.detail}
        </SectionError>
      ) : (
        <RegionLoadError title={state.message}>{state.detail}</RegionLoadError>
      );
    case 'loading':
      return state.skeleton ?? <Skeleton className="h-5 w-3/4" />;
  }
}

type SectionProps = {
  title?: string;
  count?: number;
  density?: 'regular' | 'compact' | 'fact' | 'form';
  state: RegionState;
};

/** A flat group of related information. A list can use its result count as the heading. */
export function Section({ title, count, density = 'regular', state }: SectionProps) {
  const form = density === 'form';
  return (
    <section data-pattern="section" aria-label={title} className={cn('min-w-0', form && 'mt-7.5 first:mt-0')}>
      {(title || count !== undefined) && (
        <div
          data-pattern-region="heading"
          className={cn('flex items-baseline gap-2.5', !form && (density === 'regular' ? 'mb-2.5' : 'mb-1'))}
        >
          {title &&
            (state.kind === 'loading' ? (
              <Skeleton className={cn('h-5 w-24', form && 'mb-3.5')} />
            ) : (
              <SectionTitle
                as="h2"
                fact={density === 'fact'}
                className={cn('text-foreground', form && 'mb-3.5')}
              >
                {title}
              </SectionTitle>
            ))}
          {count !== undefined && (
            <span className="text-action tabular-nums text-muted-foreground">{count}</span>
          )}
        </div>
      )}
      <div data-pattern-region="content">
        <RegionContent state={state} />
      </div>
    </section>
  );
}
