import { MapPin } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';
import { DetailColumns } from '@/components/shared/detail-columns';
import { RecordHeading, StandardRecordHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RecordTitle } from '@/components/shared/record-title';
import { Section, type RegionState } from '@/components/shared/section';
import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ActionPlaceholder,
  type LoadingTools,
  type RecordAction,
  RecordButton,
  type RecordLabel,
  type RecordTools,
  ToolsPlaceholder,
} from './record-actions';
import { RecordContent, RecordDock, recordStep, type RecordGroups } from './record-groups';

type Crumb = { label: string; href: string };
type StandardState =
  | (RecordGroups &
      RecordTools & {
        kind: 'ready';
        title: string;
        badges?: ReactElement;
        customer?: ReactNode;
        address?: ReactNode;
        companion?: RecordAction;
        utility?: ReactElement | string;
        feedback?: ReactNode;
        quick?: readonly RecordAction[];
      })
  | (RecordGroups &
      LoadingTools & {
        kind: 'loading';
        companion?: RecordLabel;
        /** On a phone the title takes one line, as a person's name usually does. */
        shortTitle?: boolean;
        /** `small`: the page shows its state in the small pill. */
        badges?: boolean | 'small' | 'pair';
        /** `own-line`: on a phone the name takes a line of its own, as a company's usually does. */
        customer?: boolean | 'own-line';
        address?: boolean;
        /** Keeps the line under the state free, for a record that always has one. */
        utility?: boolean;
        feedback?: ReactElement;
        quick?: readonly RecordLabel[];
      })
  | Extract<RegionState, { kind: 'empty' | 'failed' }>;

export type StandardRecord = {
  variant: 'standard';
  back: Crumb;
  crumbs?: readonly Crumb[];
  /** The area a page outside the app shell belongs to, above the title. */
  eyebrow?: string;
  /** Names a button that reads the page again, for a record that others change. */
  refresh?: string;
  state: StandardState;
} & ({ number: string; fallback?: string } | { number?: never; fallback: string });

function Summary({ state }: { state: StandardState }) {
  if (state.kind !== 'ready' && state.kind !== 'loading') return null;
  const { badges, customer, address } = state;
  if (!badges && !customer && !address) return null;
  return (
    <div className="record-meta mt-2 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-action wrap-anywhere text-muted-foreground">
      {badges &&
        (state.kind === 'ready' ? (
          badges
        ) : (
          <Skeleton
            className={cn(
              'w-20 rounded-sm',
              state.badges === 'small' ? 'h-5' : 'h-5.5',
              state.badges === 'pair' && 'w-48',
            )}
          />
        ))}
      {customer &&
        (state.kind === 'ready' ? (
          <span>{customer}</span>
        ) : (
          <span className={cn('flex min-h-5 items-center', state.customer === 'own-line' && 'max-md:w-full')}>
            <Skeleton className="h-4 w-28" />
          </span>
        ))}
      {address && (
        <span className="flex min-h-5 min-w-0 items-center gap-2 max-md:w-full">
          {customer && (
            <span aria-hidden className="hidden md:block">
              ·
            </span>
          )}
          <MapPin aria-hidden className="size-4 shrink-0 md:hidden" />
          {state.kind === 'ready' ? address : <Skeleton className="h-4 w-48 max-w-full" />}
        </span>
      )}
    </div>
  );
}

function QuickActions({ state }: { state: StandardState }) {
  // Hidden while empty: quick actions are optional shortcuts.
  if ((state.kind !== 'ready' && state.kind !== 'loading') || !state.quick?.length) return null;
  return (
    <div data-pattern-region="quick" className="mt-3.5 flex gap-2 md:hidden">
      {state.kind === 'ready'
        ? state.quick.map((item) => <RecordButton key={item.id} item={item} place="quick" />)
        : state.quick.map((item, index) => <ActionPlaceholder key={index} item={item} place="quick" />)}
    </div>
  );
}

/**
 * The standard record without its menu. A route's loading page draws it alone: its scripts load
 * beside the page's own, and `RecordPage` would bring the menu's a second time.
 */
export function RecordPageFrame({ tools, ...props }: StandardRecord & { tools?: ReactElement | null }) {
  const { back, crumbs = [], eyebrow, number, refresh, state } = props;
  const step = state.kind === 'loading' || state.kind === 'ready' ? recordStep(state) : undefined;
  const compare = (state.kind === 'ready' || state.kind === 'loading') && !!state.compareFacts;
  const fallback = props.number === undefined ? props.fallback : (props.fallback ?? props.number);
  const title = state.kind === 'loading' ? null : state.kind === 'ready' ? state.title : fallback;
  return (
    <PageShell pattern="record-page">
      <PageBody className={compare ? 'p-0 sm:p-0 record-check' : 'p-0 sm:p-0'}>
        <div className="record-body mx-auto px-4 sm:px-6 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
          <StandardRecordHeader
            breadcrumbs={[back, ...crumbs, ...(number ? [{ label: number }] : [])]}
            actions={
              state.kind === 'loading' ? (
                <>
                  {state.companion && <ActionPlaceholder item={state.companion} place="edit" />}
                  <ToolsPlaceholder {...state} />
                  {refresh && <IconButtonSkeleton />}
                </>
              ) : (
                <>
                  {state.kind === 'ready' && state.companion && (
                    <RecordButton item={state.companion} place="edit" />
                  )}
                  {tools}
                </>
              )
            }
          />
          <div className="record-summary mb-4.5 flow-root pt-3 md:pt-0">
            {eyebrow && (
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{eyebrow}</p>
            )}
            <RecordHeading standard>
              <RecordTitle title={title} short={state.kind === 'loading' && state.shortTitle} />
            </RecordHeading>
            <Summary state={state} />
            {state.kind === 'loading' && state.utility && (
              <span className="mt-1 flex min-h-5 items-center">
                <Skeleton className="h-4 w-56 max-w-full" />
              </span>
            )}
            {state.kind === 'ready' &&
              (typeof state.utility === 'string' ? (
                <p className="mt-1 text-action text-muted-foreground">{state.utility}</p>
              ) : (
                state.utility
              ))}
            {(state.kind === 'ready' || state.kind === 'loading') && state.feedback}
            <QuickActions state={state} />
          </div>
          {state.kind === 'ready' || state.kind === 'loading' ? (
            <DetailColumns layout="standard">
              <RecordContent groups={state} />
            </DetailColumns>
          ) : (
            <Section state={state} />
          )}
        </div>
      </PageBody>
      {step && !('region' in step) && step.docked && <RecordDock step={step} />}
    </PageShell>
  );
}
