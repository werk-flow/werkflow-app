import { MapPin } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';
import { DetailColumns } from '@/components/shared/detail-columns';
import { RecordHeading, StandardRecordHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RecordTitle } from '@/components/shared/record-title';
import { Section, type RegionState } from '@/components/shared/section';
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
        /** A line below the state; a sentence comes muted. */
        utility?: ReactElement | string;
        feedback?: ReactNode;
        quick?: readonly RecordAction[];
      })
  | (RecordGroups &
      LoadingTools & {
        kind: 'loading';
        /** One line for records whose titles are short; two by default. */
        titleLines?: 1 | 2;
        badges?: boolean;
        customer?: boolean;
        address?: boolean;
        quick?: readonly RecordLabel[];
      })
  | Extract<RegionState, { kind: 'empty' | 'failed' }>;

export type StandardRecord = {
  variant: 'standard';
  back: Crumb;
  crumbs?: readonly Crumb[];
  state: StandardState;
} & ({ number: string; fallback?: string } | { number?: never; fallback: string });

function Summary({ state }: { state: StandardState }) {
  if (state.kind !== 'ready' && state.kind !== 'loading') return null;
  const { badges, customer, address } = state;
  if (!badges && !customer && !address) return null;
  return (
    <div className="record-meta mt-2 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-action wrap-anywhere text-muted-foreground">
      {badges && (state.kind === 'ready' ? badges : <Skeleton className="h-5 w-20 rounded-full" />)}
      {customer && (state.kind === 'ready' ? <span>{customer}</span> : <Skeleton className="h-4 w-28" />)}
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
  const { back, crumbs = [], number, state } = props;
  const fallback = props.number === undefined ? props.fallback : (props.fallback ?? props.number);
  const title = state.kind === 'loading' ? null : state.kind === 'ready' ? state.title : fallback;
  const step = state.kind === 'loading' || state.kind === 'ready' ? recordStep(state) : undefined;
  return (
    <PageShell pattern="record-page">
      <PageBody className="p-0 sm:p-0">
        <div className="record-body mx-auto px-4 sm:px-6 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
          <StandardRecordHeader
            breadcrumbs={[back, ...crumbs, ...(number ? [{ label: number }] : [])]}
            actions={state.kind === 'loading' ? <ToolsPlaceholder {...state} /> : tools}
          />
          <div className="record-summary mb-4.5 flow-root pt-3 md:pt-0">
            <RecordHeading standard>
              <RecordTitle title={title} lines={state.kind === 'loading' ? state.titleLines : undefined} />
            </RecordHeading>
            <Summary state={state} />
            {state.kind === 'ready' &&
              (typeof state.utility === 'string' ? (
                <p className="mt-1 text-action text-muted-foreground">{state.utility}</p>
              ) : (
                state.utility
              ))}
            {state.kind === 'ready' && state.feedback}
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
      {step && !('region' in step) && <RecordDock step={step} />}
    </PageShell>
  );
}
