import type { ReactElement, ReactNode } from 'react';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import { EmptyState, type EmptyStateProps } from '@/components/ui/empty-state';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';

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
  density?: 'regular' | 'compact' | 'fact';
  state: RegionState;
};

/** A flat group of related information. A list can use its result count as the heading. */
export function Section({ title, count, density = 'regular', state }: SectionProps) {
  return (
    <section data-pattern="section" aria-label={title} className="min-w-0">
      {(title || count !== undefined) && (
        <div
          data-pattern-region="heading"
          className={
            density !== 'regular' ? 'mb-1 flex items-baseline gap-2.5' : 'mb-2.5 flex items-baseline gap-2.5'
          }
        >
          {title &&
            (state.kind === 'loading' ? (
              <Skeleton className="h-5 w-24" />
            ) : (
              <SectionTitle as="h2" fact={density === 'fact'} className="text-foreground">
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
