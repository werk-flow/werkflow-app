import { MapPin } from 'lucide-react';
import type { ComponentType, ReactElement, ReactNode } from 'react';
import { DetailColumns } from '@/components/shared/detail-columns';
import { RecordHeading, StandardRecordHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RecordTitle } from '@/components/shared/record-title';
import { Section, type RegionState } from '@/components/shared/section';
import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { cn } from '@/lib/utils';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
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
type StandardLoading = RecordGroups &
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
    /** Reserve a line of text, or supply the placeholder for a control. */
    utility?: boolean | ReactElement;
    feedback?: ReactElement;
    quick?: readonly RecordLabel[];
  };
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
  | StandardLoading
  | Extract<RegionState, { kind: 'empty' | 'failed' }>;

export type StandardRecord = {
  variant: 'standard';
  back: Crumb;
  crumbs?: readonly Crumb[];
  /** The area a page outside the app shell belongs to, above the title. */
  eyebrow?: string;
  /** Names a button that reads the page again, for a record that others change. */
  refresh?: string;
  /**
   * For a page that keeps its last read, such as `KeptRecordRegion`: around the header's `tools` and around
   * all below the path, so the way back stays outside. Passed in, so that no loading page carries it.
   */
  region?: ComponentType<{ tools?: boolean; children: ReactNode }>;
  state: StandardState;
} & (
  | { number: string; fallback?: string }
  /** `null`: the record brings its number or name, which then ends the path. */
  | { number: null; fallback?: string }
  /** The path ends at the area. A loading page says so, or its arrow would go once a name arrives. */
  | {
      number?: never;
      fallback: string;
      state: Exclude<StandardState, StandardLoading> | (StandardLoading & { unnumbered: true });
    }
);

function Summary({ state }: { state: StandardState }) {
  if (state.kind !== 'ready' && state.kind !== 'loading') return null;
  const { badges, customer, address, companion } = state;
  if (!badges && !customer && !address) return null;
  const details = (
    <>
      {customer && (
        <span
          className={cn(
            companion && 'min-w-24.5 flex-1 sm:flex-initial',
            state.kind === 'loading' && 'flex min-h-5 items-center',
            state.kind === 'loading' && state.customer === 'own-line' && 'max-md:w-full',
          )}
        >
          {state.kind === 'ready' ? customer : <span {...skeletonProps('h-4 w-28')} />}
        </span>
      )}
      {address && (
        <span className="flex min-h-5 min-w-0 items-center gap-2 max-md:w-full">
          {customer && (
            <span aria-hidden className="hidden md:block">
              ·
            </span>
          )}
          <MapPin aria-hidden className="size-4 shrink-0 md:hidden" />
          {state.kind === 'ready' ? address : <span {...skeletonProps('h-4 w-48 max-w-full')} />}
        </span>
      )}
    </>
  );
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
              state.badges === 'pair' && (companion ? 'w-52' : 'w-48'),
            )}
          />
        ))}
      {/* Keep the pair together below the badges when a second action leaves little space.
          Only the title gets two lines on phones. The details expand independently. */}
      {companion ? (
        <div className="contents min-w-0 grow basis-64 items-center gap-x-2.5 md:flex [&_.line-clamp-2]:[-webkit-line-clamp:1]">
          {details}
        </div>
      ) : (
        details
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

/** The header's own steps, or the places they will take. */
function HeaderTools({
  refresh,
  region: Region,
  state,
  tools,
}: Pick<StandardRecord, 'refresh' | 'region' | 'state'> & { tools: ReactNode }) {
  if (state.kind === 'loading')
    return (
      <>
        {state.companion && <ActionPlaceholder item={state.companion} place="edit" />}
        <ToolsPlaceholder {...state} />
        {refresh && <IconButtonSkeleton />}
      </>
    );
  const steps = (
    <>
      {state.kind === 'ready' && state.companion && <RecordButton item={state.companion} place="edit" />}
      {tools}
    </>
  );
  return Region ? <Region tools>{steps}</Region> : steps;
}

/**
 * The standard record without its menu. A route's loading page draws it alone: its scripts load
 * beside the page's own, and `RecordPage` would bring the menu's a second time.
 */
export function RecordPageFrame({ tools, ...props }: StandardRecord & { tools?: ReactElement | null }) {
  const { back, crumbs = [], eyebrow, number, region: Region, state } = props;
  const record = state.kind === 'ready' || state.kind === 'loading' ? state : null;
  const step = record && recordStep(record);
  const utility = record?.utility;
  const fallback = props.fallback ?? props.number ?? null;
  const title = state.kind === 'loading' ? null : state.kind === 'ready' ? state.title : fallback;
  const heading = <RecordTitle title={title} short={state.kind === 'loading' && state.shortTitle} />;
  const content = (
    <>
      {/* Clear the floated tools together when two labelled buttons would crowd the identity. */}
      <div
        className={cn(
          'record-summary mb-4.5 flow-root pt-3',
          record?.companion ? 'max-xl:clear-both xl:pt-0' : 'md:pt-0',
        )}
      >
        {eyebrow && (
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{eyebrow}</p>
        )}
        <RecordHeading standard>
          {record?.companion ? (
            <span className="flex min-h-14 items-center md:min-h-8">{heading}</span>
          ) : (
            heading
          )}
        </RecordHeading>
        <Summary state={state} />
        {utility === true ? (
          <span className="mt-1 flex min-h-5 items-center">
            <span {...skeletonProps('h-4 w-56 max-w-full')} />
          </span>
        ) : typeof utility === 'string' ? (
          <p className="mt-1 text-action text-muted-foreground">{utility}</p>
        ) : (
          utility && <div className="mt-2 empty:hidden">{utility}</div>
        )}
        {record?.feedback}
        <QuickActions state={state} />
      </div>
      {state.kind === 'ready' || state.kind === 'loading' ? (
        <DetailColumns layout="standard">
          <RecordContent groups={state} />
        </DetailColumns>
      ) : (
        <Section state={state} />
      )}
    </>
  );
  return (
    <PageShell pattern="record-page">
      <PageBody className={record?.compareFacts ? 'p-0 sm:p-0 record-check' : 'p-0 sm:p-0'}>
        <div className="record-body mx-auto px-4 sm:px-6 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
          <StandardRecordHeader
            breadcrumbs={[back, ...crumbs, ...(number ? [{ label: number }] : [])]}
            nameToCome={number === null}
            actions={<HeaderTools {...props} tools={tools} />}
          />
          {Region ? <Region>{content}</Region> : content}
        </div>
      </PageBody>
      {step && !('region' in step) && step.docked && <RecordDock step={step} />}
    </PageShell>
  );
}
